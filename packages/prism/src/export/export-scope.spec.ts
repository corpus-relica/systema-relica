import { ExportService } from "./export.service";
import { PrismWebSocketGateway } from "../websocket/websocket.gateway";

/**
 * The export page's creators and relation-types lists read the caller's
 * collections, which Portal sends from the session (#1381).
 */
describe("Export option lists — caller's collections (#1381)", () => {
  let getFactMetadataUniqueValues: jest.Mock;
  let exportService: ExportService;
  let gateway: PrismWebSocketGateway;

  const request = (payload: any) => ({
    id: "req-1",
    type: "request" as const,
    payload,
  });

  beforeEach(() => {
    getFactMetadataUniqueValues = jest.fn().mockResolvedValue(["benson"]);
    exportService = new ExportService(
      { getFactMetadataUniqueValues } as any,
      {} as any,
      {} as any,
    );
    gateway = new PrismWebSocketGateway({} as any, {} as any, exportService);
  });

  it.each([
    ["handleGetExportCreators", "author"],
    ["handleGetExportFactTypes", "rel_type"],
  ] as const)(
    "%s asks Archivist for %s values in the caller's collections",
    async (handler, field) => {
      const response: any = await gateway[handler](
        {} as any,
        request({ userId: 7, visibleCollections: ["11", "22"] }) as any,
      );

      expect(response.success).toBe(true);
      expect(response.data).toEqual({ success: true, data: ["benson"] });
      expect(getFactMetadataUniqueValues).toHaveBeenCalledWith(field, [
        "11",
        "22",
      ]);
    },
  );

  it.each(["handleGetExportCreators", "handleGetExportFactTypes"] as const)(
    "%s refuses a request without the caller's collections",
    async (handler) => {
      const response: any = await gateway[handler](
        {} as any,
        request({ userId: 7 }) as any,
      );

      expect(response.success).toBe(false);
      expect(response.error).toBe("Missing required field: visibleCollections");
      expect(getFactMetadataUniqueValues).not.toHaveBeenCalled();
    },
  );

  it.each(["handleGetExportCreators", "handleGetExportFactTypes"] as const)(
    "%s refuses collections that aren't UID text (#34)",
    async (handler) => {
      for (const visibleCollections of [[11, 22], ["0"], ["abc"], "11"]) {
        const response: any = await gateway[handler](
          {} as any,
          request({ userId: 7, visibleCollections }) as any,
        );
        expect(response.success).toBe(false);
      }
      expect(getFactMetadataUniqueValues).not.toHaveBeenCalled();
    },
  );
});
