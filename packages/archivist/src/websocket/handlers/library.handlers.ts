import { Injectable } from "@nestjs/common";
import {
  LibraryEditCommitPayloadSchema,
  LibraryEditPreviewPayloadSchema,
  type LibraryEditPreview,
  type LibraryEditResult,
} from "@relica/websocket-contracts";
import { LibraryEditService } from "../../library/library-edit.service";
import { callerOf } from "../../method-runtime/method-caller";

/**
 * Changing the library on purpose (#1340). Routed on ArchivistGateway, like
 * every handler: decorators on handler classes are inert. Errors propagate
 * (a denial included), so the gateway answers them as errors; a refused
 * edit is data.
 */
@Injectable()
export class LibraryHandlers {
  constructor(private readonly library: LibraryEditService) {}

  async handlePreview(payload: unknown): Promise<LibraryEditPreview> {
    const parsed = LibraryEditPreviewPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error("library:preview-edit needs { edit, callerScope }");
    }
    // The admin who asked (#1454): refused before anything runs without one
    const author = callerOf(parsed.data);
    return this.library.preview(
      parsed.data.edit,
      parsed.data.callerScope,
      author,
    );
  }

  async handleCommit(payload: unknown): Promise<LibraryEditResult> {
    const parsed = LibraryEditCommitPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error("library:commit-edit needs { edit, key, callerScope }");
    }
    const { edit, key, callerScope } = parsed.data;
    const author = callerOf(parsed.data);
    return this.library.commit(edit, key, callerScope, author);
  }
}
