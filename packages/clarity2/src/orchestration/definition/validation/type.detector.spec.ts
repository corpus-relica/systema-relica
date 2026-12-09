import { TypeDetector } from "./type.detector";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";

describe("TypeDetector.detectFromUid", () => {
  const detectorFor = (entityType: string, category: string) =>
    new TypeDetector({
      getEntityType: jest.fn().mockResolvedValue(entityType),
      getEntityCategory: jest.fn().mockResolvedValue(category),
    } as unknown as ArchivistService);

  it("gives a state the state domain (#1155)", async () => {
    await expect(
      detectorFor("individual", "state").detectFromUid("1000006384", ["1"]),
    ).resolves.toEqual({
      domain: "state",
      entityType: "individual",
      category: "state",
    });
  });

  it.each([
    ["physical object", "physical-object"],
    ["aspect", "aspect"],
    ["information", "information"],
    ["role", "role"],
    ["relation", "relation"],
    ["occurrence", "occurrence"],
    ["anything", "entity"],
  ])("maps the category %s to the %s domain", async (category, domain) => {
    const detected = await detectorFor("kind", category).detectFromUid("1", [
      "1",
    ]);

    expect(detected.domain).toBe(domain);
  });

  it("calls an unknown category unknown", async () => {
    const detected = await detectorFor("kind", "nonsense").detectFromUid("1", [
      "1",
    ]);

    expect(detected.domain).toBe("unknown");
  });
});
