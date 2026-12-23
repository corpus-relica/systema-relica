import { Injectable, Logger } from "@nestjs/common";
import { Socket } from "socket.io";

import { PullService } from "../../pull/pull.service";
import { PushService } from "../../pull/push.service";
import { PullSpec } from "../../pull/pull.types";
import { requireCallerScope } from "../../fact/delete-access";
import { forWireCreate, forWireEdit } from "../../fact/wire-columns";
import { isTempUid, isUid, Uid } from "@relica/types";

interface PullFetchPayload {
  rootUid: Uid;
  spec: Record<string, unknown>;
  visibleCollections: Uid[];
}

interface PushScaffoldPayload {
  spec: Record<string, unknown>;
  payload: Record<string, unknown>;
  options?: Record<string, unknown>;
  visibleCollections: Uid[];
}

@Injectable()
export class PullHandlers {
  private readonly logger = new Logger(PullHandlers.name);

  constructor(
    private readonly pullService: PullService,
    private readonly pushService: PushService,
  ) {}

  async handlePullFetch(payload: PullFetchPayload, _client: Socket) {
    const { rootUid, spec, visibleCollections } = payload ?? {};

    if (!isUid(rootUid)) {
      throw new Error(
        'A rootUid is required: a UID as text ("730000", "#34E-1")',
      );
    }

    if (!spec || typeof spec !== "object") {
      throw new Error("Spec object is required");
    }

    if (!Array.isArray(visibleCollections)) {
      throw new Error("visibleCollections array is required");
    }

    const scopedCollections = visibleCollections.filter(isUid);

    this.logger.debug(`Executing pull fetch for UID ${rootUid}`);
    const result = await this.pullService.pull(
      rootUid,
      spec as PullSpec,
      scopedCollections,
    );
    return { result };
  }

  async handlePushScaffold(payload: PushScaffoldPayload, _client: Socket) {
    const { spec, payload: data, options, visibleCollections } = payload ?? {};

    if (!spec || typeof spec !== "object") {
      throw new Error("Spec object is required");
    }

    if (!data || typeof data !== "object") {
      throw new Error("Payload object is required");
    }

    if (!Array.isArray(visibleCollections)) {
      throw new Error("visibleCollections array is required");
    }

    this.logger.debug(`Executing push scaffold`);
    const result = await this.pushService.scaffold(
      spec as PullSpec,
      data,
      visibleCollections.filter(isUid),
      options,
    );
    return result;
  }

  async handlePushPersist(
    payload: { drafts: any[]; callerScope?: unknown },
    _client: Socket,
  ) {
    const scope = requireCallerScope(payload);
    const { drafts: sent } = payload ?? {};

    if (!sent || !Array.isArray(sent)) {
      throw new Error("Drafts array is required");
    }
    // A draft with a temp fact UID is a create, any other an edit (the
    // test prepareDraftsForPersist uses for isNew); each is cleaned of the
    // history columns the same way as the fact actions (#1452).
    const drafts = sent.map(({ fact_uid, ...rest }: any) =>
      isTempUid(fact_uid)
        ? forWireCreate({ fact_uid, ...rest })
        : { fact_uid, ...forWireEdit(rest) },
    );

    if (drafts.length === 0) {
      throw new Error("Drafts array cannot be empty");
    }

    this.logger.debug(`Executing push persist for ${drafts.length} drafts`);

    // Prepare drafts for persistence (resolve UIDs and capture isNew state)
    const preparedDrafts =
      await this.pushService.prepareDraftsForPersist(drafts);

    // Persist the prepared drafts with upsert logic
    const result = await this.pushService.persist(preparedDrafts, scope);

    return result;
  }
}
