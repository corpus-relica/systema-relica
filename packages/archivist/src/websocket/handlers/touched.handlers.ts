import { Injectable } from "@nestjs/common";
import {
  FactsTouchedPayloadSchema,
  FactsTouchedSummary,
} from "@relica/websocket-contracts";
import { FactsTouchedService } from "../../events/facts-touched.service";

/**
 * After direct SQL (#951). Routed on ArchivistGateway, like every handler:
 * decorators on handler classes are inert.
 */
@Injectable()
export class TouchedHandlers {
  constructor(private readonly touched: FactsTouchedService) {}

  handleFactsTouched(payload: unknown): Promise<FactsTouchedSummary> {
    const parsed = FactsTouchedPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error(
        "facts:touched needs { factUids?: positive integers[], entityUids?: positive integers[] }, naming at least one",
      );
    }
    return this.touched.touch(parsed.data);
  }
}
