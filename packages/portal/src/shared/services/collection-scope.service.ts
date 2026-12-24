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
  isDefinitionRefusedMessage,
  isUnavailableMessage,
} from "@relica/websocket-contracts";
import { isUid, type Uid } from "@relica/types";
import { uidOrNull, uidsOf } from "../uids";
import { uidRefusalMessage } from "../pipes";
import { ShutterRestClientService } from "./shutter-rest-client.service";

export interface CollectionScopeResult {
  visibleCollections: Uid[];
  defaultCollectionId: Uid | null;
  ownedCollections: Uid[];
  activeEnvironmentId?: string | null;
  personUid?: Uid | null;
}

/**
 * Answers the caller description Archivist decides by, from the session only: they
 * may write and delete in their default and the collections they own, among those
 * they see.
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

export interface CollectionMarks {
  isOwned: boolean;
  isDefault: boolean;
}

export type MarkedCollections<T> = T extends readonly (infer E)[]
  ? (E & CollectionMarks)[]
  : T;

/**
 * Marks each listed collection with whether the caller owns it and whether it is
 * their default, from the session. Anything that isn't a list passes through.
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

/** Answers the collections the caller owns besides their default. */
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
 * denial (`isDenialMessage`) as 403; a fact naming an entity the caller can't
 * see (`isUnavailableMessage`), or an admin's refused definition
 * (`isDefinitionRefusedMessage`), as 422. Rethrows anything else unchanged.
 */
export function rethrowDenial(error: unknown): never {
  if (error instanceof Error && isDenialMessage(error.message)) {
    throw new ForbiddenException(error.message);
  }
  if (
    error instanceof Error &&
    (isUnavailableMessage(error.message) ||
      isDefinitionRefusedMessage(error.message))
  ) {
    throw new UnprocessableEntityException(error.message);
  }
  throw error;
}

export class FactCreateRefusal extends Error {
  constructor(
    message: string,
    readonly reason: "badRequest" | "unauthorized",
  ) {
    super(message);
    this.name = "FactCreateRefusal";
  }
}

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
 * Throws FactCreateRefusal, naming the column, if one of these columns holds
 * anything but a UID as text, null or "".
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
 * Describes the caller on a fact they create, in place, from the session: who wrote
 * it, and the collection it goes to. No collection means their default, and
 * `global: true` asks for a fact in none. Drops what a client may not say: a scope,
 * the collection's name, an author.
 * @throws FactCreateRefusal if the session has no username or no default to use, or
 * if a UID column holds anything but a UID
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
 * Drops from a fact update what a client may not say: a scope and the collection's
 * name. Fills nothing in.
 * @throws FactCreateRefusal if a UID column holds anything but a UID
 */
export function describeFactUpdate(fact: Record<string, any>): void {
  refuseNonTextUids(fact, [...FACT_UID_COLUMNS, "collection_uid"]);
  delete fact.collection_name;
  delete fact.callerScope;
  delete fact.deleteScope;
}

/** Does what describeFactCreate does, with its refusals as HTTP errors. */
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

/** Does what describeFactUpdate does, with its refusal as a 400. */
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

export interface MethodCaller {
  author: string;
  authorUid: Uid | null;
}

/**
 * Answers who runs a method, from the session: the author of every fact it writes.
 * @throws FactCreateRefusal if the session has no username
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

/** Does what describeMethodCaller does, with its refusal as a 401. */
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

  /**
   * Answers what the account behind a token may see and write: its own
   * collections and the public ones, with its default collection, its
   * environment and its person.
   * @throws forbidden when it sees no collection, service unavailable when its
   * settings or the public collections can't be read
   */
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

    const defaultCollectionId = uidOrNull(userSettings?.default_collection_id);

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
