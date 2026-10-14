import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import {
  CREATE_DENIED_MESSAGE,
  ADMIN_REQUIRED_MESSAGE,
  DELETE_DENIED_MESSAGE,
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import { ShutterRestClientService } from "./shutter-rest-client.service";

export interface CollectionScopeResult {
  visibleCollections: number[];
  defaultCollectionId: number | null;
  /** Collections the caller owns, their default included (#1288). */
  ownedCollections: number[];
  activeEnvironmentId?: string | null;
  personUid?: number | null;
}

/**
 * The caller description (#1045), built from session-resolved scope and never
 * from a client payload: a user may write and delete in their own default and
 * in the collections they own (#1288); public collections are read-only to
 * everyone but admins. Archivist enforces it.
 */
export function toDeleteScope(session: {
  visibleCollections?: number[] | null;
  defaultCollectionId?: number | null;
  ownedCollections?: number[] | null;
  isAdmin?: boolean | null;
}): DeleteScope {
  const numbers = (uids?: number[] | null) =>
    (uids ?? [])
      .map((uid) => Number(uid))
      .filter((uid) => Number.isFinite(uid));
  const defaultCollectionId =
    session.defaultCollectionId != null &&
    Number.isFinite(Number(session.defaultCollectionId))
      ? Number(session.defaultCollectionId)
      : null;
  const visible = numbers(session.visibleCollections);
  return {
    visibleCollections: visible,
    // An owned collection only counts once it is visible, so a stale session
    // never writes where it can't read.
    writableCollections: Array.from(
      new Set([
        ...(defaultCollectionId != null ? [defaultCollectionId] : []),
        ...numbers(session.ownedCollections).filter((uid) =>
          visible.includes(uid),
        ),
      ]),
    ),
    defaultCollectionId,
    isAdmin: session.isAdmin === true,
  };
}

/** The caller's marks on each listed collection (#1288, #1312). */
export interface CollectionMarks {
  isOwned: boolean;
  isDefault: boolean;
}

/** A list gets the marks on each entry; anything else is passed through. */
export type MarkedCollections<T> = T extends readonly (infer E)[]
  ? (E & CollectionMarks)[]
  : T;

/**
 * Mark Archivist's collections list for the caller (#1288, #1312): which
 * ones they own (`isOwned`) and which is their default (`isDefault`), from the
 * session. Archivist's own marks (`writable`, `isPublic`) pass through. The
 * REST list and both WS lists answer through this, so they can't drift.
 */
export function markCollections<T>(
  collections: T,
  session: {
    defaultCollectionId?: number | null;
    ownedCollections?: number[] | null;
  },
): MarkedCollections<T> {
  if (!Array.isArray(collections)) return collections as MarkedCollections<T>;
  const owned = new Set(
    (session.ownedCollections ?? []).map((uid) => Number(uid)),
  );
  const defaultUid =
    session.defaultCollectionId != null
      ? Number(session.defaultCollectionId)
      : null;
  return collections.map((collection: any) => ({
    ...collection,
    isOwned: owned.has(Number(collection.uid)),
    isDefault: defaultUid != null && Number(collection.uid) === defaultUid,
  })) as MarkedCollections<T>;
}

/** The owned collections other than the default: what methods add (#1288). */
export function ownedBesidesDefault(session: {
  defaultCollectionId?: number | null;
  ownedCollections?: number[] | null;
}): number[] {
  return (session.ownedCollections ?? [])
    .map((uid) => Number(uid))
    .filter(
      (uid) =>
        Number.isFinite(uid) && uid !== Number(session.defaultCollectionId),
    );
}

/**
 * Archivist's opaque denials (#1045, #1072, #1102) and its refusal of a
 * non-admin method author (#1326); each maps to 403.
 */
export const DENIAL_MESSAGES: readonly string[] = [
  ADMIN_REQUIRED_MESSAGE,
  DELETE_DENIED_MESSAGE,
  UPDATE_DENIED_MESSAGE,
  CREATE_DENIED_MESSAGE,
];

/**
 * REST: turn one of Archivist's opaque denials into a 403 carrying the same
 * generic message. Anything else is rethrown unchanged.
 */
export function rethrowDenial(error: unknown): never {
  if (error instanceof Error && DENIAL_MESSAGES.includes(error.message)) {
    throw new ForbiddenException(error.message);
  }
  throw error;
}

/** A fact create refused before it reaches Archivist (#1102). */
export class FactCreateRefusal extends Error {
  constructor(
    message: string,
    readonly reason: "badRequest" | "unauthorized",
  ) {
    super(message);
    this.name = "FactCreateRefusal";
  }
}

/**
 * Describe the caller on a fact they create (#1102), in place. Archivist
 * decides where they may write, from the caller scope (toDeleteScope);
 * Portal only fills what the session knows:
 * - author: the session's username, whatever the client sent. No username
 *   (a guest, or a token minted before the claim existed) refuses the write
 *   rather than fall back to the email, which a public collection would show
 *   to everyone.
 * - collection_uid: absent means the caller's default. One that is present
 *   but not a number is refused; it used to become global.
 * - collection_name, callerScope, deleteScope: dropped. Archivist names the
 *   collection from its uid, and the scope comes from the session only.
 */
export function describeFactCreate(
  fact: Record<string, any>,
  session: { username?: string | null; defaultCollectionId?: number | null },
): void {
  if (!session.username) {
    throw new FactCreateRefusal(
      "Your session has no username; sign in again to write facts",
      "unauthorized",
    );
  }
  fact.author = session.username;

  const absent =
    fact.collection_uid === undefined ||
    fact.collection_uid === null ||
    fact.collection_uid === "";
  if (absent) {
    if (session.defaultCollectionId != null) {
      fact.collection_uid = Number(session.defaultCollectionId);
    }
  } else {
    const collectionUid = Number(fact.collection_uid);
    if (!Number.isFinite(collectionUid)) {
      throw new FactCreateRefusal(
        "collection_uid must be a collection UID",
        "badRequest",
      );
    }
    fact.collection_uid = collectionUid;
  }

  delete fact.collection_name;
  delete fact.callerScope;
  delete fact.deleteScope;
}

/** REST: describeFactCreate, with its refusals as HTTP errors. */
export function describeFactCreateForRest(
  fact: Record<string, any>,
  session: { username?: string | null; defaultCollectionId?: number | null },
): void {
  try {
    describeFactCreate(fact, session);
  } catch (error) {
    if (error instanceof FactCreateRefusal) {
      throw error.reason === "unauthorized"
        ? new UnauthorizedException(error.message)
        : new BadRequestException(error.message);
    }
    throw error;
  }
}

@Injectable()
export class CollectionScopeService {
  private readonly logger = new Logger(CollectionScopeService.name);

  constructor(
    private readonly shutterClient: ShutterRestClientService,
    private readonly archivistClient: ArchivistSocketClient,
  ) {}

  async resolveForJwt(jwt: string): Promise<CollectionScopeResult> {
    let userSettings: {
      default_collection_id: number | null;
      active_environment_id: string | null;
      person_uid?: number | null;
      owned_collection_ids?: number[] | null;
    } | null = null;
    let publicCollectionUids: number[] = [];

    try {
      [userSettings, publicCollectionUids] = await Promise.all([
        this.shutterClient.getUserSettings(jwt),
        this.archivistClient.getPublicCollectionUids(),
      ]);
    } catch (error) {
      this.logger.error("Failed to resolve visible collections", error);
      throw new ServiceUnavailableException(
        "Failed to resolve collection visibility for session",
      );
    }

    const parsedDefaultCollection =
      userSettings?.default_collection_id != null
        ? Number(userSettings.default_collection_id)
        : null;
    const defaultCollectionId =
      parsedDefaultCollection != null &&
      Number.isFinite(parsedDefaultCollection)
        ? parsedDefaultCollection
        : null;

    // Collections the user owns (#1288), recorded by Shutter; the default is
    // always one of them.
    const ownedCollections = Array.from(
      new Set([
        ...(defaultCollectionId != null ? [defaultCollectionId] : []),
        ...(userSettings?.owned_collection_ids ?? [])
          .map((uid) => Number(uid))
          .filter((uid) => Number.isFinite(uid)),
      ]),
    );

    const visibleCollections = Array.from(
      new Set([
        ...ownedCollections,
        ...(publicCollectionUids || [])
          .map((uid) => Number(uid))
          .filter((uid) => Number.isFinite(uid)),
      ]),
    );

    if (visibleCollections.length === 0) {
      throw new ForbiddenException(
        "No visible collections available for this user",
      );
    }

    const parsedPersonUid =
      userSettings?.person_uid != null ? Number(userSettings.person_uid) : null;

    return {
      visibleCollections,
      defaultCollectionId,
      ownedCollections,
      activeEnvironmentId: userSettings?.active_environment_id ?? null,
      personUid:
        parsedPersonUid != null && Number.isFinite(parsedPersonUid)
          ? parsedPersonUid
          : null,
    };
  }

  /**
   * Validate and enforce collection access for an UPDATE (#1051 owns the
   * update rule). Creates go through describeFactCreate instead (#1102).
   * Mirrors the WebSocket gateway's enforceWriteCollectionAccess() logic.
   *
   * - Auto-fills fact.collection_uid from defaultCollectionId when absent
   * - Allows collection_uid === 0 (globally visible, no scoping)
   * - Throws ForbiddenException if collection_uid is not in visibleCollections
   *
   * Mutates the fact object in-place (same as the WS implementation).
   */
  enforceWriteAccess(
    fact: Record<string, any>,
    visibleCollections: number[],
    defaultCollectionId: number | null,
  ): void {
    // Auto-fill from default when absent/null/empty
    if (
      (fact.collection_uid === undefined ||
        fact.collection_uid === null ||
        fact.collection_uid === "") &&
      defaultCollectionId != null
    ) {
      fact.collection_uid = defaultCollectionId;
    }

    const collectionUid = Number(fact.collection_uid);

    // collection_uid 0 or absent means globally visible — no collection scoping
    if (!collectionUid || collectionUid === 0) {
      fact.collection_uid = 0;
      return;
    }

    if (!Number.isFinite(collectionUid)) {
      throw new ForbiddenException(
        "collection_uid is required for fact writes",
      );
    }

    if (!visibleCollections.includes(collectionUid)) {
      throw new ForbiddenException(
        `Write access denied for collection_uid ${collectionUid}`,
      );
    }

    fact.collection_uid = collectionUid;
  }
}
