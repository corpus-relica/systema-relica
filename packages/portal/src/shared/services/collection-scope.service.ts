import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { DeleteScope, isDenialMessage } from "@relica/websocket-contracts";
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
 * REST: turn one of Archivist's denials (`isDenialMessage`: the opaque ones,
 * the admin refusal, an update denial naming a visible collection, #1340)
 * into a 403 carrying the same message. Anything else is rethrown unchanged.
 */
export function rethrowDenial(error: unknown): never {
  if (error instanceof Error && isDenialMessage(error.message)) {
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
 * - author_uid (#1453): the session's person UID (Gellish column 6, the UID
 *   half of author), whatever the client sent; none when the session has no
 *   person. creator_uid is left as the client stated it.
 * - collection_uid: absent means the caller's default. One that is present
 *   but not a number is refused; it used to become global.
 * - collection_name, callerScope, deleteScope: dropped. Archivist names the
 *   collection from its uid, and the scope comes from the session only.
 */
export function describeFactCreate(
  fact: Record<string, any>,
  session: {
    username?: string | null;
    defaultCollectionId?: number | null;
    personUid?: number | null;
  },
): void {
  if (!session.username) {
    throw new FactCreateRefusal(
      "Your session has no username; sign in again to write facts",
      "unauthorized",
    );
  }
  fact.author = session.username;
  // Gellish column 6 (#1453): the UID half of the author pair, the session's
  // person; a client's own claim is replaced, or removed when the session has
  // none. creator_uid (column 13) is the client's to state.
  const person = Number(session.personUid);
  if (session.personUid != null && Number.isFinite(person)) {
    fact.author_uid = person;
  } else {
    delete fact.author_uid;
  }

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

/**
 * A fact update as Archivist gets it (#1051): the caller's own claims to a
 * scope and the collection's name are dropped, Archivist deciding from the
 * session's description and naming the collection from its UID. Nothing is
 * filled in: an absent collection_uid leaves the fact where it is, and one
 * that differs from the stored collection moves it.
 */
export function describeFactUpdate(fact: Record<string, any>): void {
  delete fact.collection_name;
  delete fact.callerScope;
  delete fact.deleteScope;
}

/** REST: describeFactCreate, with its refusals as HTTP errors. */
export function describeFactCreateForRest(
  fact: Record<string, any>,
  session: {
    username?: string | null;
    defaultCollectionId?: number | null;
    personUid?: number | null;
  },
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

/** Who runs a method (#1454), as Portal tells Archivist. */
export interface MethodCaller {
  author: string;
  authorUid: number | null;
}

/**
 * The caller of a method, from the session (#1454): the username becomes
 * the `author` of every fact the method writes and the person UID its
 * `author_uid`. Same rule as describeFactCreate: no username (a guest, or a
 * token minted before the claim existed) refuses the call rather than fall
 * back to the email, and a payload's own claim is never read. A session
 * with no person (an srt_ token whose scope has none) gives null.
 */
export function describeMethodCaller(session: {
  username?: string | null;
  personUid?: number | string | null;
}): MethodCaller {
  if (!session.username) {
    throw new FactCreateRefusal(
      "Your session has no username; sign in again to run methods",
      "unauthorized",
    );
  }
  const person = Number(session.personUid);
  return {
    author: session.username,
    authorUid:
      session.personUid != null && Number.isFinite(person) ? person : null,
  };
}

/** REST: describeMethodCaller, with its refusal as 401. */
export function describeMethodCallerForRest(session: {
  username?: string | null;
  personUid?: number | string | null;
}): MethodCaller {
  try {
    return describeMethodCaller(session);
  } catch (error) {
    if (error instanceof FactCreateRefusal) {
      throw new UnauthorizedException(error.message);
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
}
