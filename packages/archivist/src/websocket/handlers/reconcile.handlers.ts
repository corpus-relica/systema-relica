import { Injectable } from "@nestjs/common";
import {
  ReconcileAttachPayloadSchema,
  ReconcileListPayloadSchema,
  ReconcilePreviewPayloadSchema,
  type AttachPreview,
  type AttachResult,
  type CutOffList,
} from "@relica/websocket-contracts";
import { CutOffService } from "../../reconciliation/cut-off.service";
import { AttachService } from "../../reconciliation/attach.service";

/**
 * Things cut off from "anything", and re-attaching them (#1397). Routed on
 * ArchivistGateway, like every handler: decorators on handler classes are
 * inert. Errors propagate (a denial included), so the gateway answers them
 * as errors; a refused attach is data.
 */
@Injectable()
export class ReconcileHandlers {
  constructor(
    private readonly cutOff: CutOffService,
    private readonly attachService: AttachService,
  ) {}

  async handleList(payload: unknown): Promise<CutOffList> {
    const parsed = ReconcileListPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error("reconcile:list-cut-off needs { limit?, callerScope }");
    }
    return this.cutOff.list(parsed.data.callerScope, parsed.data.limit);
  }

  async handlePreview(payload: unknown): Promise<AttachPreview> {
    const parsed = ReconcilePreviewPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error(
        "reconcile:preview-attach needs { breakUid, targetUid, definition?, author, callerScope }",
      );
    }
    const { callerScope, ...request } = parsed.data;
    return this.attachService.preview(request, callerScope);
  }

  async handleAttach(payload: unknown): Promise<AttachResult> {
    const parsed = ReconcileAttachPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error(
        "reconcile:attach needs { breakUid, targetUid, definition?, author, callerScope }",
      );
    }
    const { callerScope, ...request } = parsed.data;
    return this.attachService.attach(request, callerScope);
  }
}
