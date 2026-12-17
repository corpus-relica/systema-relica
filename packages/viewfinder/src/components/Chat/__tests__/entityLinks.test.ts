import { PortalUserActions } from "@relica/websocket-contracts";
import { entityUidFromHref, focusEntityMessages } from "../entityLinks";

// NOUS writes the entities it mentions as `[name](entity:UID)`; the chat
// turns those into links that show the entity in the graph.
describe("entity links in NOUS answers", () => {
  it("reads the UID out of an entity: link, as text", () => {
    expect(entityUidFromHref("entity:1000000114")).toBe("1000000114");
    expect(entityUidFromHref(" entity:730044 ")).toBe("730044");
  });

  it("reads a # number, encoded or raw (#33)", () => {
    expect(entityUidFromHref("entity:%2334E-1")).toBe("#34E-1");
    expect(entityUidFromHref("entity:#34E-1")).toBe("#34E-1");
    expect(entityUidFromHref("entity:%23340E-2")).toBe("#340E-2");
  });

  it("leaves every other link alone", () => {
    expect(entityUidFromHref("https://example.com")).toBeNull();
    expect(entityUidFromHref("entity:")).toBeNull();
    expect(entityUidFromHref("entity:12abc")).toBeNull();
    expect(entityUidFromHref("entity:0")).toBeNull();
    expect(entityUidFromHref("entity:007")).toBeNull();
    expect(entityUidFromHref("entity:#007")).toBeNull();
    expect(entityUidFromHref("entity:%E0%A4%A")).toBeNull();
    expect(entityUidFromHref("javascript:alert(1)")).toBeNull();
    expect(entityUidFromHref(undefined)).toBeNull();
  });

  it("focuses the graph by loading the entity, then selecting it", () => {
    // Selecting alone does not put an entity in the graph; every other
    // "go to this entity" link in Viewfinder sends the same pair.
    expect(focusEntityMessages("1000000114", 26, "env-1")).toEqual([
      [
        PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY,
        { uid: "1000000114", userId: 26, environmentId: "env-1" },
      ],
      [
        PortalUserActions.SELECT_ENTITY,
        { uid: "1000000114", userId: 26, environmentId: "env-1" },
      ],
    ]);
  });
});
