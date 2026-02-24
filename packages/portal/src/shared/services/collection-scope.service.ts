import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ArchivistSocketClient } from '@relica/websocket-clients';
import { ShutterRestClientService } from './shutter-rest-client.service';

export interface CollectionScopeResult {
  visibleCollections: number[];
  defaultCollectionId: number | null;
  activeEnvironmentId?: string | null;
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
    } | null = null;
    let publicCollectionUids: number[] = [];

    try {
      [userSettings, publicCollectionUids] = await Promise.all([
        this.shutterClient.getUserSettings(jwt),
        this.archivistClient.getPublicCollectionUids(),
      ]);
    } catch (error) {
      this.logger.error('Failed to resolve visible collections', error);
      throw new ServiceUnavailableException(
        'Failed to resolve collection visibility for session',
      );
    }

    const parsedDefaultCollection =
      userSettings?.default_collection_id != null
        ? Number(userSettings.default_collection_id)
        : null;
    const defaultCollectionId =
      parsedDefaultCollection != null && Number.isFinite(parsedDefaultCollection)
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
      throw new ForbiddenException('No visible collections available for this user');
    }

    return {
      visibleCollections,
      defaultCollectionId,
      activeEnvironmentId: userSettings?.active_environment_id ?? null,
    };
  }
}
