import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { ShutterRestClientService } from "./shutter-rest-client.service";

export interface CollectionScopeResult {
  visibleCollections: number[];
  defaultCollectionId: number | null;
  activeEnvironmentId?: string | null;
  personUid?: number | null;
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

    const visibleCollections = Array.from(
      new Set([
        ...(defaultCollectionId != null ? [defaultCollectionId] : []),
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
      activeEnvironmentId: userSettings?.active_environment_id ?? null,
      personUid:
        parsedPersonUid != null && Number.isFinite(parsedPersonUid)
          ? parsedPersonUid
          : null,
    };
  }

  /**
   * Validate and enforce collection access for a write operation.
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
