import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import {
  DeleteScope,
  isDenialMessage,
  isUnavailableMessage,
} from "@relica/websocket-contracts";
import { isUid, type Uid } from "@relica/types";
import { uidOrNull, uidsOf } from "../uids";
import { uidRefusalMessage } from "../pipes";
import { ShutterRestClientService } from "./shutter-rest-client.service";

export interface CollectionScopeResult {
  visibleCollections: Uid[];
  defaultCollectionId: Uid | null;
  /** Collections the caller owns, their default included (#1288). */
  ownedCollections: Uid[];
  activeEnvironmentId?: string | null;
  personUid?: Uid | null;
}

/**
 * The caller description (#1045), built from session-resolved scope and never
 * from a client payload: a user may write and delete in their own default and
 * in the collections they own (#1288); public collections are read-only to
 * everyone but admins. Archivist enforces it.
 */
export function toDeleteScope(session: {
  visibleCollections?: readonly unknown[] | null;
  defaultCollectionId?: unknown;
  ownedCollections?: readonly unknown[] | null;
  isAdmin?: boolean | null;
}): DeleteScope {
  const defaultCollectionId = uidOrNull(session.defaultCollectionId);
  const visible = uidsOf(session.visibleCollections);
  return {
    visibleCollections: visible,
    // An owned collection only counts once it is visible, so a stale session
    // never writes where it can't read.
    writableCollections: Array.from(
      new Set([
        ...(defaultCollectionId != null ? [defaultCollectionId] : []),
        ...uidsOf(session.ownedCollections).filter((uid) =>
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
    defaultCollectionId?: unknown;
    ownedCollections?: readonly unknown[] | null;
  },
): MarkedCollections<T> {
  if (!Array.isArray(collections)) return collections as MarkedCollections<T>;
  const owned = new Set(uidsOf(session.ownedCollections));
  const defaultUid = uidOrNull(session.defaultCollectionId);
  return collections.map((collection: any) => ({
    ...collection,
    isOwned: owned.has(collection.uid),
    isDefault: defaultUid != null && collection.uid === defaultUid,
  })) as MarkedCollections<T>;
}

/** The owned collections other than the default: what methods add (#1288). */
export function ownedBesidesDefault(session: {
  defaultCollectionId?: unknown;
  ownedCollections?: readonly unknown[] | null;
}): Uid[] {
  return uidsOf(session.ownedCollections).filter(
    (uid) => uid !== session.defaultCollectionId,
  );
}

/**
 * Rethrows Archivist's error as the REST answer it means, with its message: a
 * denial (`isDenialMessage`) as 403, a fact naming a thing the caller can't see
 * (`isUnavailableMessage`) as 422. Rethrows anything else unchanged.
 */
export function rethrowDenial(error: unknown): never {
  if (error instanceof Error && isDenialMessage(error.message)) {
    throw new ForbiddenException(error.message);
  }
  if (error instanceof Error && isUnavailableMessage(error.message)) {
    throw new UnprocessableEntityException(error.message);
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
 * The fact columns a client fills with a UID. collection_uid has its own
 * rules (absent = the default, global: true); author_uid and successor_uid
 * are replaced or ignored whatever the client sends.
 */
const FACT_UID_COLUMNS = [
  "fact_uid",
  "lh_object_uid",
  "rel_type_uid",
  "rh_object_uid",
  "lh_role_uid",
  "rh_role_uid",
  "uom_uid",
  "lh_context_uid",
  "validity_context_uid",
  "language_uid",
  "creator_uid",
] as const;

/**
 * UIDs are text (#32): each UID column a fact names is a UID as text, or
 * null or "" (not given). A JSON number isn't one: Archivist's temp check
 * takes text, so a number 1 was stored as the thing itself (the live check
 * found every signup's person stored as "1"). Refused, never converted.
 */
function refuseNonTextUids(
  fact: Record<string, any>,
  columns: readonly string[],
): void {
  for (const column of columns) {
    const value = fact[column];
    if (value === undefined || value === null || value === "") continue;
    if (!isUid(value)) {
      throw new FactCreateRefusal(uidRefusalMessage(column), "badRequest");
    }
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
 * - collection_uid: absent (or null, or "") means the caller's default, and a
 *   session with no default is refused rather than written global. One that
 *   is present but not UID text is refused: `0` and `"0"` are no UID (#32).
 * - global: true (#32) asks for a global fact: collection_uid goes to
 *   Archivist as null, and Archivist decides (admins only). It can't come
 *   with a collection_uid. The marker is removed. A client that sends null
 *   for "not picked" so never publishes a fact by accident (#1102).
 * - collection_name, callerScope, deleteScope: dropped. Archivist names the
 *   collection from its uid, and the scope comes from the session only.
 * - every other UID column (lh, rel, rh, roles, unit …): UID text, or null
 *   or "" when not given; a JSON number is refused (#32).
 */
export function describeFactCreate(
  fact: Record<string, any>,
  session: {
    username?: string | null;
    defaultCollectionId?: unknown;
    personUid?: unknown;
  },
): void {
  if (!session.username) {
    throw new FactCreateRefusal(
      "Your session has no username; sign in again to write facts",
      "unauthorized",
    );
  }
  refuseNonTextUids(fact, FACT_UID_COLUMNS);
  fact.author = session.username;
  // Gellish column 6 (#1453): the UID half of the author pair, the session's
  // person; a client's own claim is replaced, or removed when the session has
  // none. creator_uid (column 13) is the client's to state.
  const person = uidOrNull(session.personUid);
  if (person != null) {
    fact.author_uid = person;
  } else {
    delete fact.author_uid;
  }

  const global = fact.global;
  delete fact.global;
  if (global !== undefined && typeof global !== "boolean") {
    throw new FactCreateRefusal("global must be true or false", "badRequest");
  }
  const absent =
    fact.collection_uid === undefined ||
    fact.collection_uid === null ||
    fact.collection_uid === "";
  if (global === true) {
    if (!absent) {
      throw new FactCreateRefusal(
        "A global fact has no collection: send global: true without a collection_uid",
        "badRequest",
      );
    }
    fact.collection_uid = null;
  } else if (absent) {
    const defaultCollectionId = uidOrNull(session.defaultCollectionId);
    if (defaultCollectionId == null) {
      throw new FactCreateRefusal(
        "Your session has no default collection; name a collection_uid",
        "badRequest",
      );
    }
    fact.collection_uid = defaultCollectionId;
  } else if (!isUid(fact.collection_uid)) {
    throw new FactCreateRefusal(
      'collection_uid must be a collection UID: digits as text ("1000000000")',
      "badRequest",
    );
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
 * that differs from the stored collection moves it. The UID columns are text
 * (#32): a number is refused as on a create (FactCreateRefusal, badRequest),
 * and so is a collection_uid that isn't a UID (null makes a fact global).
 */
export function describeFactUpdate(fact: Record<string, any>): void {
  refuseNonTextUids(fact, [...FACT_UID_COLUMNS, "collection_uid"]);
  delete fact.collection_name;
  delete fact.callerScope;
  delete fact.deleteScope;
}

/** REST: describeFactCreate, with its refusals as HTTP errors. */
export function describeFactCreateForRest(
  fact: Record<string, any>,
  session: {
    username?: string | null;
    defaultCollectionId?: unknown;
    personUid?: unknown;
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

/** REST: describeFactUpdate, with its refusal as a 400. */
export function describeFactUpdateForRest(fact: Record<string, any>): void {
  try {
    describeFactUpdate(fact);
  } catch (error) {
    if (error instanceof FactCreateRefusal) {
      throw new BadRequestException(error.message);
    }
    throw error;
  }
}

/** Who runs a method (#1454), as Portal tells Archivist. */
export interface MethodCaller {
  author: string;
  authorUid: Uid | null;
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
  personUid?: unknown;
}): MethodCaller {
  if (!session.username) {
    throw new FactCreateRefusal(
      "Your session has no username; sign in again to run methods",
      "unauthorized",
    );
  }
  return {
    author: session.username,
    authorUid: uidOrNull(session.personUid),
  };
}

/** REST: describeMethodCaller, with its refusal as 401. */
export function describeMethodCallerForRest(session: {
  username?: string | null;
  personUid?: unknown;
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
      default_collection_id: Uid | null;
      active_environment_id: string | null;
      person_uid?: Uid | null;
      owned_collection_ids?: Uid[] | null;
    } | null = null;
    let publicCollectionUids: Uid[] = [];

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

    // Shutter (#29) and Archivist (#30) answer UIDs as text; anything that
    // isn't UID text is dropped, never converted (#32).
    const defaultCollectionId = uidOrNull(userSettings?.default_collection_id);

    // Collections the user owns (#1288), recorded by Shutter; the default is
    // always one of them.
    const ownedCollections = uidsOf([
      ...(defaultCollectionId != null ? [defaultCollectionId] : []),
      ...(userSettings?.owned_collection_ids ?? []),
    ]);

    const visibleCollections = uidsOf([
      ...ownedCollections,
      ...(publicCollectionUids || []),
    ]);

    if (visibleCollections.length === 0) {
      throw new ForbiddenException(
        "No visible collections available for this user",
      );
    }

    return {
      visibleCollections,
      defaultCollectionId,
      ownedCollections,
      activeEnvironmentId: userSettings?.active_environment_id ?? null,
      personUid: uidOrNull(userSettings?.person_uid),
    };
  }
}
