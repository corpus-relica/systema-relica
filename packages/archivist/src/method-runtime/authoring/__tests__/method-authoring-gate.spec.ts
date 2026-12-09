import {
  METHOD_AUTHOR_CHANGED_MESSAGE,
  METHOD_AUTHOR_INVALID_MESSAGE,
} from "@relica/websocket-contracts";
import { MethodAuthoringGate } from "../method-authoring-gate";
import { Uid } from "@relica/types";

// #1327: preview, then write with the preview's key.
describe("MethodAuthoringGate", () => {
  const PERSON = "990010";
  const CHAIR = "40018";
  const DRIVES = "9001";
  const admin = {
    visibleCollections: ["1"],
    writableCollections: ["1"],
    defaultCollectionId: "1",
    isAdmin: true,
  };

  type Listed = { entityUid: Uid; name: string; dsl: string };
  let listed: Listed[];
  let stored: Record<Uid, { name: string; fd: any; system?: boolean }>;
  let wiring: Record<
    Uid,
    {
      kindUid: Uid;
      kindName: string;
      side: "kind" | "individual";
      factUid: Uid;
    }[]
  >;
  let registry: any, author: any, gate: MethodAuthoringGate;

  beforeEach(() => {
    listed = [{ entityUid: "50", name: "rename", dsl: "return $self" }];
    stored = {};
    wiring = {};
    registry = {
      lookup: jest.fn(async () => undefined),
      listAll: jest.fn(async () => listed),
      lookupByEntityUid: jest.fn(async (uid: Uid) =>
        stored[uid]
          ? {
              factUid: "1",
              name: stored[uid].name,
              fullDefinition: JSON.stringify(stored[uid].fd),
            }
          : undefined,
      ),
      isSystemMethod: jest.fn(async (uid: Uid) => !!stored[uid]?.system),
      mountsOf: jest.fn(async (uid: Uid) => wiring[uid] ?? []),
    };
    author = {
      defineMethod: jest.fn(async () => ({ methodEntityUid: "77" })),
      updateDefinition: jest.fn(async () => ({})),
      removeDefinition: jest.fn(async () => ({ removed: true })),
    };
    const graph = {
      execQuery: jest.fn(async (_sql: string, [uid]: Uid[]) =>
        uid === "404" ? [] : [{ name: uid === CHAIR ? "chair" : "person" }],
      ),
    };
    const gellish = {
      getRequiredRoles: jest.fn(async () => ({
        role1: { uid: "1", name: "driver", definedOn: DRIVES },
        role2: { uid: "2", name: "driven", definedOn: DRIVES },
      })),
    };
    const validation = {
      canPlayRoleP: jest.fn(async (kind: Uid, role: Uid) =>
        role === "1" ? kind === PERSON : true,
      ),
    };
    const cache = { lineageOf: jest.fn(async (uid: Uid) => [uid, "2850"]) };
    gate = new MethodAuthoringGate(
      registry,
      author,
      graph as any,
      gellish as any,
      validation as any,
      cache as any,
    );
  });

  const drives = {
    name: "drives",
    kindUid: PERSON,
    params: [{ name: "otherUid", type: "uid", required: true }],
    dsl: `let $self = $entityUid.$entityName
let $other = $otherUid.$otherName
$self > ${DRIVES} > $other`,
  };

  describe("define", () => {
    it("previews a clean define with a key, writing nothing", async () => {
      const p = await gate.previewDefine(drives);
      expect(p).toMatchObject({
        op: "define",
        name: "drives",
        mounts: [{ kindUid: PERSON, kindName: "person", side: "individual" }],
        reasons: [],
        warnings: [],
      });
      expect(p.key).toMatch(/^[0-9a-f]{64}$/);
      expect(author.defineMethod).not.toHaveBeenCalled();
    });

    it("writes with that key", async () => {
      const { key } = await gate.previewDefine(drives);
      expect(await gate.define(drives, key!)).toEqual({
        outcome: "written",
        op: "define",
        methodEntityUid: "77",
        name: "drives",
        warnings: [],
      });
      expect(author.defineMethod).toHaveBeenCalledWith(
        "drives",
        PERSON,
        drives.params,
        drives.dsl,
        undefined,
        undefined,
        undefined,
      );
    });

    it("refuses as changed when what is sent isn't what was previewed", async () => {
      const { key } = await gate.previewDefine(drives);
      expect(
        await gate.define({ ...drives, description: "edited" }, key!),
      ).toEqual({
        outcome: "refused",
        reason: "changed",
        message: METHOD_AUTHOR_CHANGED_MESSAGE,
        reasons: [],
      });
      expect(author.defineMethod).not.toHaveBeenCalled();
    });

    it.each([
      ["a parse error", { dsl: "let $x =" }, /^The DSL doesn't parse: /],
      [
        "an unknown bracket key",
        {
          dsl: `let $self = $entityUid.$entityName\n$self > 1727 > $self [unit=$self]`,
        },
        /^Unknown bracket key \[unit=…\]/,
      ],
      [
        "an unmounted invoke target",
        { dsl: `let $self = $entityUid.$entityName\ninvoke: nowhere($self)` },
        /^invoke: 'nowhere' isn't a mounted method$/,
      ],
      [
        "a mount on something that isn't a kind",
        { kindUid: "404" },
        /^404 isn't a kind/,
      ],
      [
        "a kind that can't play the role",
        { kindUid: CHAIR },
        /^Things of chair \(40018\) can't play 'driver'/,
      ],
    ])("refuses %s, with no key", async (_, change, reason) => {
      const input = { ...drives, ...change };
      const p = await gate.previewDefine(input);
      expect(p.key).toBeUndefined();
      expect(p.reasons).toEqual(
        expect.arrayContaining([expect.stringMatching(reason)]),
      );
      const result = await gate.define(input, "any");
      expect(result.outcome).toBe("refused");
      expect(author.defineMethod).not.toHaveBeenCalled();
    });

    it("allows a body that calls a mounted method or itself", async () => {
      const p = await gate.previewDefine({
        ...drives,
        dsl: `${drives.dsl}\ninvoke: rename($self)\ninvoke: drives($self)`,
      });
      expect(p.reasons).toEqual([]);
    });

    it("refuses a name already mounted on that kind and side", async () => {
      registry.lookup.mockResolvedValueOnce({ entityUid: "12" });
      const p = await gate.previewDefine(drives);
      expect(p.reasons).toEqual([
        "A method 'drives' is already mounted on person (990010) for its individuals (method 12): update that one instead",
      ]);
      expect(registry.lookup).toHaveBeenCalledWith(
        PERSON,
        "drives",
        "individual",
      );
    });

    it("refuses as invalid with the reasons when the key matches but a check fails", async () => {
      // The key of a refused preview isn't shown, but a matching send is
      // still refused for its reasons.
      const input = { ...drives, kindUid: CHAIR };
      const { key } = await (gate as any).checkDefine(input);
      expect(await gate.define(input, key)).toMatchObject({
        outcome: "refused",
        reason: "invalid",
        message: METHOD_AUTHOR_INVALID_MESSAGE,
      });
    });
  });

  describe("update", () => {
    beforeEach(() => {
      stored[60] = {
        name: "drives",
        fd: { params: drives.params, dsl: drives.dsl },
      };
      wiring[60] = [
        {
          kindUid: PERSON,
          kindName: "person",
          side: "individual",
          factUid: "600",
        },
      ];
    });

    it("checks the merged body against every mount and writes with the key", async () => {
      const p = await gate.previewUpdate("60", { description: "drives a car" });
      expect(p.definition).toMatchObject({
        dsl: drives.dsl,
        description: "drives a car",
      });
      expect(
        await gate.update("60", { description: "drives a car" }, p.key!),
      ).toMatchObject({
        outcome: "written",
        op: "update",
      });
      expect(author.updateDefinition).toHaveBeenCalledWith("60", {
        dsl: undefined,
        params: undefined,
        returns: undefined,
        description: "drives a car",
      });
    });

    it("refuses as changed after someone else edits or remounts it", async () => {
      const { key } = await gate.previewUpdate("60", { description: "x" });
      wiring[60] = [
        {
          kindUid: CHAIR,
          kindName: "chair",
          side: "individual",
          factUid: "600",
        },
      ];
      expect(
        (await gate.update("60", { description: "x" }, key!)).outcome,
      ).toBe("refused");
      expect(author.updateDefinition).not.toHaveBeenCalled();
    });

    it("refuses a system method and a native one", async () => {
      stored[60].system = true;
      stored[61] = {
        name: "getRequiredRoles",
        fd: { params: [], native: "getRequiredRoles" },
      };
      expect((await gate.previewUpdate("60", {})).reasons).toContain(
        "System methods can't be changed",
      );
      expect((await gate.previewUpdate("61", {})).reasons).toEqual([
        "'getRequiredRoles' is a native method: its body is TypeScript, not a DSL to update",
      ]);
    });
  });

  describe("remove", () => {
    beforeEach(() => {
      stored[70] = {
        name: "describe",
        fd: { params: [], dsl: "return $self" },
      };
      wiring[70] = [
        {
          kindUid: CHAIR,
          kindName: "chair",
          side: "individual",
          factUid: "700",
        },
      ];
      listed.push(
        { entityUid: "70", name: "describe", dsl: "return $self" },
        {
          entityUid: "71",
          name: "report",
          dsl: "let $self = $entityUid.$entityName\ninvoke: describe($self)",
        },
      );
    });

    it("refuses the last method of a name that another still calls", async () => {
      const p = await gate.previewRemove("70");
      expect(p.reasons).toEqual([
        "'report' (method 71) still calls 'describe', and no other method of that name would remain: change or remove 'report' first",
      ]);
      expect(p.key).toBeUndefined();
    });

    it("removes one while another of that name remains, under the delete scope", async () => {
      listed.push({ entityUid: "72", name: "describe", dsl: "return $self" });
      const p = await gate.previewRemove("70");
      expect(p.reasons).toEqual([]);
      expect(await gate.remove("70", admin, p.key!)).toMatchObject({
        outcome: "written",
        op: "remove",
      });
      expect(author.removeDefinition).toHaveBeenCalledWith("70", admin);
    });
  });

  it("writes one at a time: a second define of the name sees the first", async () => {
    const { key } = await gate.previewDefine(drives);
    author.defineMethod.mockImplementation(async () => {
      registry.lookup.mockResolvedValue({ entityUid: "77" });
      return { methodEntityUid: "77" };
    });
    const [a, b] = await Promise.all([
      gate.define(drives, key!),
      gate.define(drives, key!),
    ]);
    expect([a.outcome, b.outcome]).toEqual(["written", "refused"]);
    expect(author.defineMethod).toHaveBeenCalledTimes(1);
  });
});
