import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import {
  CollectionEmptied,
  CollectionReferences,
  DeleteScope,
} from "@relica/websocket-contracts";
import { ShutterRestClientService } from "./shutter-rest-client.service";
import { toDeleteScope } from "./collection-scope.service";

/** The session fields collection work needs; WS and REST both have them. */
export interface CollectionCaller {
  userId: string | number;
  username?: string | null;
  isGuest?: boolean;
  isAdmin?: boolean | null;
  visibleCollections?: number[] | null;
  defaultCollectionId?: number | null;
  ownedCollections?: number[] | null;
}

/** Thrown when a caller may not do collection work at all (guests, no user). */
export class CollectionCallerRefusal extends Error {}

export type OwnershipChange = (
  userId: string,
  collectionUid: number,
  change: "added" | "removed",
) => void;

/**
 * Collections a user owns (#1288): create, drop, empty, and what a drop
 * would leave dangling. Two stores take part: Archivist holds the
 * collection, Shutter records its owner. Archivist decides who may do what
 * from the caller description; this service only orchestrates, and tells
 * listeners (the gateway, which keeps open sockets current) when ownership
 * changes.
 */
@Injectable()
export class CollectionsService {
  private readonly logger = new Logger(CollectionsService.name);
  private readonly listeners: OwnershipChange[] = [];

  constructor(
    private readonly archivistClient: ArchivistSocketClient,
    private readonly shutterClient: ShutterRestClientService,
  ) {}

  onOwnershipChange(listener: OwnershipChange): void {
    this.listeners.push(listener);
  }

  describe(caller: CollectionCaller): DeleteScope {
    this.requireUser(caller);
    return toDeleteScope(caller);
  }

  /**
   * Create a collection the caller owns. If Shutter can't record the owner,
   * the collection is deleted again: an unowned collection is one nobody can
   * see or drop.
   */
  async create(
    caller: CollectionCaller,
    input: { name: string; description?: string },
  ): Promise<{ uid: number; name: string; description?: string }> {
    const userId = this.requireUser(caller);
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    if (!name) {
      throw new Error(
        "Collection name is required and must be a non-empty string",
      );
    }
    const description =
      typeof input.description === "string" && input.description.trim()
        ? input.description.trim()
        : undefined;

    const created = await this.archivistClient.createCollection({
      name,
      description,
      author: caller.username ?? undefined,
    });
    const uid = Number(created?.uid);
    if (!Number.isFinite(uid)) {
      throw new Error("Archivist did not return a collection UID");
    }

    try {
      await this.shutterClient.addCollectionOwner(userId, uid);
    } catch (error) {
      this.logger.error(
        `Could not record user ${userId} as owner of collection ${uid}; deleting it`,
        error,
      );
      await this.archivistClient
        .deleteCollection(
          uid,
          { visibleCollections: [uid], writableCollections: [], isAdmin: true },
          true,
        )
        .catch((cleanup) =>
          this.logger.error(
            `Failed to delete unowned collection ${uid}`,
            cleanup,
          ),
        );
      throw new Error("Failed to record the collection's owner");
    }

    this.notify(String(caller.userId), uid, "added");
    return { uid, name, description };
  }

  /** Drop a collection (Archivist decides); forget its owner afterwards. */
  async drop(
    caller: CollectionCaller,
    collectionUid: number,
    confirmReferences = false,
  ): Promise<any> {
    const userId = this.requireUser(caller);
    const result = await this.archivistClient.deleteCollection(
      collectionUid,
      toDeleteScope(caller),
      confirmReferences,
    );
    const owned = (caller.ownedCollections ?? []).map(Number);
    if (owned.includes(collectionUid)) {
      try {
        await this.shutterClient.removeCollectionOwner(userId, collectionUid);
      } catch (error) {
        // The collection is gone; a stale ownership row only lists a UID
        // that no longer exists, and nobody else can claim it.
        this.logger.warn(
          `Collection ${collectionUid} deleted, but its owner record stays`,
          error,
        );
      }
      this.notify(String(caller.userId), collectionUid, "removed");
    }
    return result;
  }

  /** Empty a collection (Archivist decides); refused while referenced unless confirmed (#1314). */
  async empty(
    caller: CollectionCaller,
    collectionUid: number,
    confirmReferences = false,
  ): Promise<CollectionEmptied> {
    this.requireUser(caller);
    return this.archivistClient.emptyCollection(
      collectionUid,
      toDeleteScope(caller),
      confirmReferences,
    );
  }

  async references(
    caller: CollectionCaller,
    collectionUid: number,
  ): Promise<CollectionReferences> {
    this.requireUser(caller);
    return this.archivistClient.getCollectionReferences(
      collectionUid,
      toDeleteScope(caller),
    );
  }

  private requireUser(caller: CollectionCaller): number {
    const userId = Number(caller?.userId);
    if (caller?.isGuest || !Number.isInteger(userId) || userId <= 0) {
      throw new CollectionCallerRefusal(
        "Only signed-in users can manage collections",
      );
    }
    return userId;
  }

  private notify(
    userId: string,
    collectionUid: number,
    change: "added" | "removed",
  ): void {
    for (const listener of this.listeners) {
      try {
        listener(userId, collectionUid, change);
      } catch (error) {
        this.logger.warn("An ownership listener failed", error);
      }
    }
  }
}
