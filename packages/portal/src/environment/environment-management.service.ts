import { Injectable, NotFoundException } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import type { EnvironmentChangeOrigin } from "@relica/websocket-contracts";
import { ApertureWebSocketClientService } from "../shared/services/aperture-websocket-client.service";

/**
 * Environment management for the agent (#995, ADR-027).
 *
 * These operations exist already as Portal WebSocket actions. They are
 * reachable over REST too, deliberately, so that NOUS's tool transport cannot
 * reach a graph delete: `PortalSession._call` takes any action string, so
 * pointing the agent at the WebSocket would put the whole `PortalUserActions`
 * namespace — `user:deleteEntity` and `user:deleteFact` included — one string
 * away. Over REST no such route exists. That is a structural guarantee rather
 * than a coding convention, and this codebase has a documented history of the
 * latter failing silently.
 *
 * Two things differ from the WebSocket handlers, both on purpose:
 *
 *   * **`origin` is `"agent"`, hardcoded.** These routes are the agent's
 *     surface and nothing else's, so a caller cannot mislabel itself.
 *   * **Selection is visibility-checked.** `SELECT_*` over WebSocket calls
 *     `requireAuth` but not `requireVisibleCollections`, so it will happily
 *     select something the caller cannot read — after which every read about
 *     it comes back confidently empty. Refusing is the whole point.
 */
@Injectable()
export class EnvironmentManagementService {
  /** Everything reached through this service is the agent acting. */
  private static readonly ORIGIN: EnvironmentChangeOrigin = "agent";

  constructor(
    private readonly apertureClient: ApertureWebSocketClientService,
    private readonly archivistClient: ArchivistSocketClient,
  ) {}

  /**
   * The environment the agent acts on: the user's default, resolved the same
   * way Portal's WebSocket auth resolves it (`portal.gateway.ts`).
   *
   * Deliberately NOT the JWT's `environmentId` claim, which is minted
   * (`scoped-token.service.ts`) but ignored by that auth path. Using the claim
   * would be more correct in isolation and would have the agent acting on one
   * environment while its own event tracker watched another — a silent
   * divergence, tracked separately as #998.
   */
  async resolveEnvironmentId(userId: string): Promise<string> {
    const body = await this.apertureClient.getEnvironment(Number(userId));
    const env = body?.environment ?? body;
    const id = env?.id;

    if (id === undefined || id === null) {
      throw new NotFoundException(
        `No environment found for user ${userId}`,
      );
    }
    return String(id);
  }

  /**
   * Refuse to act on an entity the caller cannot see.
   *
   * Probed with the entity's definitive facts (1146/1225/1726) read in the
   * caller's scope: no visible defining fact means the entity is not theirs to
   * select. Known false refusal — ungrounded root entities such as 730000
   * ("anything") have no definitive facts and so cannot be selected this way.
   * Accepted: a clear refusal on a rare entity beats a silent selection
   * followed by empty reads on every common one.
   */
  private async assertVisible(
    uid: number,
    visibleCollections: number[],
  ): Promise<void> {
    const result = await this.archivistClient.getDefinitiveFacts(
      uid,
      visibleCollections,
    );

    // Presence is keyed on the rows, never on truthiness: the socket client
    // resolves `{success, data: null}` for a miss, which is itself truthy.
    const facts = Array.isArray(result) ? result : (result?.facts ?? result?.data);

    if (!Array.isArray(facts) || facts.length === 0) {
      throw new NotFoundException(
        `Entity ${uid} is not in your visible collections`,
      );
    }
  }

  /** Refuse to select a nonexistent or out-of-scope fact. */
  private async assertFactVisible(
    uid: number,
    visibleCollections: number[],
  ): Promise<void> {
    const result = await this.archivistClient.getFact(uid, visibleCollections);
    const fact = result?.fact ?? result?.data ?? result;

    if (String(fact?.fact_uid) !== String(uid)) {
      throw new NotFoundException(
        `Fact ${uid} is not in your visible collections`,
      );
    }
  }

  // -- loads ---------------------------------------------------------------

  async loadEntity(
    userId: string,
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.loadEntity(
      Number(userId),
      uid,
      environmentId,
      visibleCollections,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async loadEntities(
    userId: string,
    uids: number[],
    visibleCollections: number[],
  ): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.loadMultipleEntities(
      Number(userId),
      uids,
      environmentId,
      visibleCollections,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async loadAllRelatedFacts(
    userId: string,
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.loadAllRelatedFacts(
      Number(userId),
      environmentId,
      uid,
      visibleCollections,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async loadSubtypesCone(
    userId: string,
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.loadSubtypesCone(
      Number(userId),
      uid,
      environmentId,
      visibleCollections,
      EnvironmentManagementService.ORIGIN,
    );
  }

  // -- unloads -------------------------------------------------------------

  async unloadEntity(userId: string, uid: number): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.unloadEntity(
      Number(userId),
      uid,
      environmentId,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async unloadEntities(userId: string, uids: number[]): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.unloadMultipleEntities(
      Number(userId),
      uids,
      environmentId,
      EnvironmentManagementService.ORIGIN,
    );
  }

  // -- selection -----------------------------------------------------------

  async selectEntity(
    userId: string,
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    await this.assertVisible(uid, visibleCollections);
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.selectEntity(
      Number(userId),
      environmentId,
      uid,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async selectFact(
    userId: string,
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    await this.assertFactVisible(uid, visibleCollections);
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.selectFact(
      Number(userId),
      environmentId,
      uid,
      EnvironmentManagementService.ORIGIN,
    );
  }

  // -- clear ---------------------------------------------------------------

  async clearEnvironment(userId: string): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.clearEnvironmentEntities(
      userId,
      environmentId,
      EnvironmentManagementService.ORIGIN,
    );
  }
}
