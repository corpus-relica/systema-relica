import {
  forWireCreate,
  forWireEdit,
  HistoryStatusRefusedError,
} from "../wire-columns";

describe("wire columns (#1452)", () => {
  const fact = () => ({
    lh_object_uid: "1000000001",
    rel_type_uid: "1225",
    rh_object_uid: "730044",
    partial_definition: "a thing",
    collection_uid: "1000000000",
    effective_from: "1999-05-04T00:00:00.000Z",
    successor_uid: "2000000001",
    latest_update: "2001-01-01T00:00:00.000Z",
    created_at: "2002-02-02T00:00:00.000Z",
  });

  const statuses = [
    "replaced",
    "history",
    "deleted",
    "Replaced",
    "HISTORY",
    " Deleted ",
  ];

  it("forWireCreate keeps a stated effective_from", () => {
    expect(forWireCreate(fact()).effective_from).toBe(
      "1999-05-04T00:00:00.000Z",
    );
  });

  it("forWireCreate drops successor_uid, latest_update and created_at", () => {
    const cleaned = forWireCreate(fact());
    expect(cleaned).not.toHaveProperty("successor_uid");
    expect(cleaned).not.toHaveProperty("latest_update");
    expect(cleaned).not.toHaveProperty("created_at");
  });

  it("forWireEdit drops effective_from as well and keeps the other changes", () => {
    const cleaned = forWireEdit({ ...fact(), approval_status: "accepted" });
    expect(cleaned).toEqual({
      lh_object_uid: "1000000001",
      rel_type_uid: "1225",
      rh_object_uid: "730044",
      partial_definition: "a thing",
      collection_uid: "1000000000",
      approval_status: "accepted",
    });
  });

  it("forWireCreate drops reason and keeps creator_uid and author_uid (#1453)", () => {
    const cleaned = forWireCreate({
      ...fact(),
      reason: "replaced",
      creator_uid: "1000000081",
      author_uid: "1000006983",
    });
    expect(cleaned).not.toHaveProperty("reason");
    expect(cleaned.creator_uid).toBe("1000000081");
    expect(cleaned.author_uid).toBe("1000006983");
  });

  it("forWireEdit drops reason, creator_uid and author_uid (#1453)", () => {
    const cleaned = forWireEdit({
      partial_definition: "edited",
      reason: "corrected",
      creator_uid: "1000000081",
      author_uid: "1000006983",
    });
    expect(cleaned).toEqual({ partial_definition: "edited" });
  });

  it("forWireCreate refuses replaced, history and deleted in any case", () => {
    for (const status of statuses) {
      expect(() =>
        forWireCreate({ ...fact(), approval_status: status }),
      ).toThrow(HistoryStatusRefusedError);
    }
    expect(() =>
      forWireCreate({ ...fact(), approval_status: "Replaced" }),
    ).toThrow(
      `A fact can't be given the status "Replaced": the platform sets that status when a fact ends.`,
    );
  });

  it("forWireEdit refuses replaced, history and deleted in any case", () => {
    for (const status of statuses) {
      expect(() => forWireEdit({ approval_status: status })).toThrow(
        HistoryStatusRefusedError,
      );
    }
  });

  it("passes every other column and approval_status proposed, accepted or absent through unchanged", () => {
    for (const status of ["proposed", "accepted", undefined]) {
      const sent: Record<string, any> = { ...fact() };
      if (status) sent.approval_status = status;
      const created = forWireCreate(sent);
      expect(created).toEqual({
        lh_object_uid: "1000000001",
        rel_type_uid: "1225",
        rh_object_uid: "730044",
        partial_definition: "a thing",
        collection_uid: "1000000000",
        effective_from: "1999-05-04T00:00:00.000Z",
        ...(status ? { approval_status: status } : {}),
      });
      expect(forWireEdit(sent).approval_status).toBe(status);
    }
  });

  it("never changes what it was given", () => {
    const sent = fact();
    const before = JSON.parse(JSON.stringify(sent));
    forWireCreate(sent);
    forWireEdit(sent);
    expect(sent).toEqual(before);
  });
});
