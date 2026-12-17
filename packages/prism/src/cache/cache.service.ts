import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createClient, RedisClientType } from "redis";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import type {
  EmbeddingBackfillStatus,
  TaxonomyRebuildStatus,
} from "@relica/websocket-contracts";

export interface CacheRebuildStatus {
  status: "idle" | "rebuilding" | "complete" | "error";
  progress: number;
  message?: string;
  error?: string;
}

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  private redisClient: RedisClientType;
  private rebuildStatus: CacheRebuildStatus = {
    status: "idle",
    progress: 0,
  };
  private webSocketGateway: any; // Avoid circular dependency

  constructor(
    private configService: ConfigService,
    private archivistClient: ArchivistSocketClient,
  ) {
    this.initRedisConnection();
  }

  setWebSocketGateway(gateway: any) {
    this.webSocketGateway = gateway;
  }

  private async initRedisConnection() {
    const redisUrl = this.configService.get<string>(
      "REDIS_URL",
      "redis://localhost:6379",
    );
    const redisPassword = this.configService.get<string>(
      "REDIS_PASSWORD",
      "redis",
    );

    this.redisClient = createClient({
      url: redisUrl,
      password: redisPassword,
    });

    this.redisClient.on("error", (err) => {
      console.error("Redis connection error:", err);
    });

    try {
      await this.redisClient.connect();
      console.log("✅ Connected to Redis");
    } catch (error) {
      console.error("❌ Failed to connect to Redis:", error);
    }
  }

  /**
   * Build the taxonomy caches (lineage and subtypes) by running Archivist's
   * rebuild job and waiting for it (#1047). Archivist computes them with the
   * same code its write paths use, so the result matches write-path
   * maintenance. Throws when the job fails.
   */
  async buildTaxonomyCache(
    onProgress?: (progress: number) => void,
    pollMs = 1000,
  ): Promise<TaxonomyRebuildStatus> {
    this.logger.log("[Cache] Building taxonomy caches in Archivist...");
    if (!this.archivistClient.isConnected()) {
      throw new Error("Archivist service is not connected");
    }
    let status = await this.archivistClient.startTaxonomyRebuild();
    while (status.status === "running") {
      onProgress?.(status.progress);
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      status = await this.archivistClient.getTaxonomyRebuildStatus();
    }
    if (status.status !== "complete") {
      throw new Error(
        status.error || `Taxonomy rebuild ended ${status.status}`,
      );
    }
    this.logger.log(
      `[Cache] Taxonomy caches built: ${status.lineageKeys} lineages, ${status.subtypesKeys} subtypes sets, ` +
        `${status.staleKeysRemoved} stale keys removed, ${status.c3Errors.length} entities without a lineage (a cycle), ` +
        `${status.c3Fallbacks.length} ordered without C3`,
    );
    return status;
  }

  /**
   * Fill Archivist's entity embeddings (#963) by running its backfill over
   * the whole corpus and waiting for it. It embeds through NOUS and, while
   * NOUS is unavailable, waits up to 5 minutes before giving up. Throws
   * when the job doesn't complete; setup carries on regardless.
   */
  async buildEmbeddings(
    onProgress?: (progress: number) => void,
    pollMs = 1000,
  ): Promise<EmbeddingBackfillStatus> {
    this.logger.log("[Cache] Building entity embeddings in Archivist...");
    if (!this.archivistClient.isConnected()) {
      throw new Error("Archivist service is not connected");
    }
    let status = await this.archivistClient.startEmbeddingBackfill();
    while (status.status === "running" || status.status === "waiting") {
      onProgress?.(status.progress);
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      status = await this.archivistClient.getEmbeddingBackfillStatus();
    }
    if (status.status !== "complete") {
      throw new Error(
        status.error || `Embeddings backfill ended ${status.status}`,
      );
    }
    this.logger.log(
      `[Cache] Entity embeddings built: ${status.embedded} embedded, ${status.skipped} unchanged, ` +
        `${status.failed} refused, ${status.pruned} removed (${status.model})`,
    );
    return status;
  }

  async rebuildAllCaches(): Promise<boolean> {
    if (this.rebuildStatus.status === "rebuilding") {
      throw new Error("Cache rebuild already in progress");
    }

    try {
      // Start rebuild
      this.updateRebuildStatus({
        status: "rebuilding",
        progress: 0,
        message: "Starting cache rebuild",
        error: undefined,
      });

      this.updateRebuildStatus({ message: "Building taxonomy caches" });
      await this.buildTaxonomyCache((progress) =>
        this.updateRebuildStatus({ progress }),
      );
      this.updateRebuildStatus({ progress: 100 });

      // Complete
      this.updateRebuildStatus({
        status: "complete",
        progress: 100,
        message: "Cache rebuild completed successfully",
      });

      console.log("Cache rebuild completed successfully");
      return true;
    } catch (error) {
      console.error("Error rebuilding caches:", error);
      this.updateRebuildStatus({
        status: "error",
        error: error.message,
        message: "Cache rebuild failed",
      });
      return false;
    }
  }

  private updateRebuildStatus(update: Partial<CacheRebuildStatus>) {
    this.rebuildStatus = { ...this.rebuildStatus, ...update };
    this.logger.log("Cache rebuild status updated:", this.rebuildStatus);

    // Broadcast status update via WebSocket
    if (this.webSocketGateway) {
      this.webSocketGateway.broadcastCacheUpdate(this.rebuildStatus);
    }
  }

  getRebuildStatus(): CacheRebuildStatus {
    return { ...this.rebuildStatus };
  }

  resetRebuildStatus() {
    this.rebuildStatus = {
      status: "idle",
      progress: 0,
      message: undefined,
      error: undefined,
    };

    // Broadcast status update via WebSocket
    if (this.webSocketGateway) {
      this.webSocketGateway.broadcastCacheUpdate(this.rebuildStatus);
    }
  }

  async clearCache(): Promise<{ success: boolean; error?: string }> {
    this.logger.log("[Cache] Clearing Redis cache...");
    try {
      await this.redisClient.flushAll();
      this.logger.log("✅ Successfully cleared Redis cache");

      // Reset rebuild status
      this.resetRebuildStatus();

      return { success: true };
    } catch (error) {
      this.logger.error("❌ Failed to clear Redis cache:", error);
      return { success: false, error: error.message };
    }
  }
}
