import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { PullReader } from "../../../orchestration/definition/readers/pull.reader";
import { DefinitionReadHandlers } from "./read.handlers";

describe("SCAFFOLD_FACTS reads in the caller's collections (#193)", () => {
  const client = { scaffoldFacts: jest.fn() };
  const archivist = new ArchivistService(client as any);
  const handlers = new DefinitionReadHandlers(
    null as any,
    null as any,
    null as any,
    new PullReader(archivist),
    archivist,
  );
  const spec = { name: { _field: "lh_object_name" } };
  const payload = { _uid: "1001", name: "car" };
  const options = { placeholderStart: 5 };

  beforeEach(() => {
    client.scaffoldFacts.mockReset();
    client.scaffoldFacts.mockResolvedValue({ object: {}, facts: [] });
  });

  it("passes the caller's collections to Archivist", async () => {
    const answer = await handlers.handleScaffoldFacts(null as any, {
      id: "m1",
      payload: { spec, payload, options, visibleCollections: ["500", "1049"] },
    });

    expect(answer).toMatchObject({ success: true });
    expect(client.scaffoldFacts.mock.calls).toEqual([
      [spec, payload, ["500", "1049"], options],
    ]);
  });

  it("refuses a scaffold without the caller's collections", async () => {
    for (const visibleCollections of [undefined, null, "500"]) {
      const answer = await handlers.handleScaffoldFacts(null as any, {
        id: "m1",
        payload: { spec, payload, visibleCollections },
      });

      expect(answer).toMatchObject({
        success: false,
        error: expect.stringContaining("visible collections"),
      });
    }
    expect(client.scaffoldFacts).not.toHaveBeenCalled();
  });
});
