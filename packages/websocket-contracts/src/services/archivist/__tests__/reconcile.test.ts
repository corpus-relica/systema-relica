import {
  AttachPreviewSchema,
  AttachResultSchema,
  CutOffListSchema,
  MAX_ATTACH_DEFINITION,
  MAX_CUT_OFF_BREAKS,
  ReconcileActions,
  ReconcileAttachClientPayloadSchema,
  ReconcileAttachPayloadSchema,
  ReconcileListClientPayloadSchema,
  ReconcileListPayloadSchema,
} from "../reconcile";

const callerScope = {
  visibleCollections: ["1000000000"],
  writableCollections: ["1000000000"],
  defaultCollectionId: "1000000000",
  isAdmin: false,
};

const fact = {
  lh_object_uid: "1900000001",
  lh_object_name: "Collected",
  rel_type_uid: "1146",
  rel_type_name: "is a specialization of",
  rh_object_uid: "730044",
  rh_object_name: "physical object",
  collection_uid: "1000000000",
  collection_name: "Marc's Facts",
  partial_definition: "",
  full_definition: "",
};

describe("cut-off things contract (#1397)", () => {
  it("names the actions", () => {
    expect(ReconcileActions).toEqual({
      LIST_CUT_OFF: "reconcile:list-cut-off",
      PREVIEW_ATTACH: "reconcile:preview-attach",
      ATTACH: "reconcile:attach",
    });
  });

  it("takes the caller description on the wire, never from a client", () => {
    expect(ReconcileListPayloadSchema.safeParse({ callerScope }).success).toBe(
      true,
    );
    expect(ReconcileListPayloadSchema.safeParse({}).success).toBe(false);
    expect(
      ReconcileListPayloadSchema.safeParse({
        limit: MAX_CUT_OFF_BREAKS + 1,
        callerScope,
      }).success,
    ).toBe(false);
    expect(
      ReconcileListClientPayloadSchema.parse({ limit: 10, callerScope }),
    ).toEqual({ limit: 10 });
  });

  it("takes an attach with the author and caller Portal adds", () => {
    const payload = {
      breakUid: "1900000001",
      targetUid: "730044",
      definition: "is collected",
      author: "benson",
      callerScope,
    };
    expect(ReconcileAttachPayloadSchema.safeParse(payload).success).toBe(true);
    expect(
      ReconcileAttachPayloadSchema.safeParse({ ...payload, author: "" })
        .success,
    ).toBe(false);
    expect(
      ReconcileAttachPayloadSchema.safeParse({
        ...payload,
        definition: "x".repeat(MAX_ATTACH_DEFINITION + 1),
      }).success,
    ).toBe(false);
    expect(ReconcileAttachClientPayloadSchema.parse(payload)).toEqual({
      breakUid: "1900000001",
      targetUid: "730044",
      definition: "is collected",
    });
  });

  it("describes breaks, previews and results", () => {
    expect(
      CutOffListSchema.safeParse({
        breaks: [
          {
            shape: "dead-end",
            uid: "1900000001",
            name: "Collected",
            members: [],
            below: { kinds: 2, values: 1, individuals: 1 },
            hiddenBelow: 0,
            sample: [{ uid: "1900000002", name: "Leaf", class: "kind" }],
            collection: { uid: "1000000000", name: "Marc's Facts" },
            canAttach: true,
            why: null,
          },
        ],
        total: 1,
        hidden: 0,
        computedAt: "2026-10-25T00:00:00.000Z",
        ms: 12,
      }).success,
    ).toBe(true);
    expect(
      AttachPreviewSchema.safeParse({
        fact,
        fixes: { kinds: 3, values: 1, individuals: 1 },
        hiddenFixes: 0,
        category: "physical object",
        reasons: [],
      }).success,
    ).toBe(true);
    expect(
      AttachResultSchema.safeParse({
        outcome: "attached",
        factUid: "2000000001",
        fact,
        fixes: { kinds: 3, values: 1, individuals: 1 },
        hiddenFixes: 0,
      }).success,
    ).toBe(true);
    expect(
      AttachResultSchema.safeParse({ outcome: "refused", reasons: [] }).success,
    ).toBe(false);
  });
});
