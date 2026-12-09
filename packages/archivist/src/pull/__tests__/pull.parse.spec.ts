import { buildPullQuery, edgesBelow, parsePullSpec } from "../pull.parse";
import { PullSpec } from "../pull.types";

describe("parsePullSpec — _recurse (#1344)", () => {
  const beat: PullSpec = {
    name: { _field: "lh_object_name" },
    kind: { _via: "1225", name: { _field: "rh_object_name" } },
    next: { _via: "1388", _recurse: true },
  };

  it("marks the step and the shape it repeats", () => {
    const parsed = parsePullSpec(beat);

    expect(parsed.recursive).toBe(true);
    const next = parsed.root.children.find((c) => c.key === "next")!;
    expect(next.recurse).toEqual({ max: null });
    expect(next.recurseOf).toBe(parsed.root);
    expect(parsed.root.recursion).toBe(next);
    // The step is an ordinary leaf edge of the enclosing node.
    expect(next.children).toEqual([]);
    expect(
      parsed.allowedEdges.map((e) => [e.pathPrefix.length, e.relTypeUid]),
    ).toEqual([
      [0, "1225"],
      [0, "1388"],
    ]);
  });

  it("takes a positive whole number as the most steps", () => {
    const parsed = parsePullSpec({ next: { _via: "1388", _recurse: 20 } });
    expect(parsed.root.recursion!.recurse).toEqual({ max: 20 });
  });

  it("repeats a nested node: the step's enclosing node is its parent", () => {
    const parsed = parsePullSpec({
      parts: {
        _via: "1190",
        _reverse: true,
        _array: true,
        name: { _field: "lh_object_name" },
        sub: { _via: "1190", _reverse: true, _array: true, _recurse: 3 },
      },
    });
    const parts = parsed.root.children[0];
    const sub = parts.children[0];
    expect(sub.recurseOf).toBe(parts);
    expect(parts.recursion).toBe(sub);
    expect(sub.reverse).toBe(true);
    expect(sub.array).toBe(true);
    expect(parsed.root.recursion).toBeUndefined();
  });

  it("treats _recurse: false as no recursion", () => {
    const parsed = parsePullSpec({ next: { _via: "1388", _recurse: false } });
    expect(parsed.recursive).toBe(false);
    expect(parsed.root.recursion).toBeUndefined();
  });

  it.each([0, -1, 2.5, "yes", null])("refuses _recurse: %p", (value) => {
    expect(() =>
      parsePullSpec({ next: { _via: "1388", _recurse: value as any } }),
    ).toThrow(/_recurse must be true or a positive whole number/);
  });

  it("refuses keys of its own beside _recurse", () => {
    expect(() =>
      parsePullSpec({
        next: {
          _via: "1388",
          _recurse: true,
          name: { _field: "rh_object_name" },
        },
      }),
    ).toThrow(
      /repeats the shape of the root and can't have keys of its own: name/,
    );
    expect(() =>
      parsePullSpec({
        next: { _via: "1388", _recurse: true, _category: true },
      }),
    ).toThrow(/keys of its own: _category/);
  });

  it("refuses two _recurse steps on one node", () => {
    expect(() =>
      parsePullSpec({
        next: { _via: "1388", _recurse: true },
        prev: { _via: "1388", _reverse: true, _recurse: true },
      }),
    ).toThrow(/the root has two _recurse nodes \('next' and 'prev'\)/);
  });

  it("refuses repeating a node with _type", () => {
    expect(() =>
      parsePullSpec({
        period: {
          _via: "4872",
          _type: ["1225", "2064"],
          next: { _via: "1388", _recurse: true },
        },
      }),
    ).toThrow(
      /can't repeat 'period': _recurse doesn't repeat a node with _type/,
    );
  });

  it("refuses _recurse at the top of the spec", () => {
    expect(() => parsePullSpec({ _recurse: true } as any)).toThrow(
      /_recurse goes on a child node/,
    );
  });
});

describe("edgesBelow + buildPullQuery anchors (#1344)", () => {
  it("cuts a node's subtree loose, relative to that node", () => {
    const parsed = parsePullSpec({
      scene: {
        _via: "1254",
        _reverse: true,
        _array: true,
        kind: { _via: "1225", name: { _field: "rh_object_name" } },
        said: { _via: "4786", words: { _via: "4996" } },
        next: { _via: "1388", _recurse: true },
      },
      other: { _via: "5644" },
    });
    const scene = parsed.root.children[0];
    const below = edgesBelow(parsed.allowedEdges, scene.path);

    expect(
      below.edges.map((e) => [
        e.pathPrefix.map((s) => s.relTypeUid),
        e.relTypeUid,
      ]),
    ).toEqual([
      [[], "1225"],
      [[], "4786"],
      [["4786"], "4996"],
      [[], "1388"],
    ]);
    expect(below.maxDepth).toBe(2);
    // The originals are untouched.
    expect(parsed.allowedEdges[1].pathPrefix).toHaveLength(1);
  });

  it("keeps the one-root SQL as it was, and anchors on an array for many", () => {
    const parsed = parsePullSpec({ next: { _via: "1388" } });
    const one = buildPullQuery(parsed.allowedEdges, parsed.maxDepth);
    const many = buildPullQuery(parsed.allowedEdges, parsed.maxDepth, "many");

    expect(one).toContain(
      "WHERE (ae.reverse = false AND f.lh_object_uid = $1)\n       OR (ae.reverse = true AND f.rh_object_uid = $1)",
    );
    expect(many).toContain(
      "WHERE (ae.reverse = false AND f.lh_object_uid = ANY($1::text[]))\n       OR (ae.reverse = true AND f.rh_object_uid = ANY($1::text[]))",
    );
    expect(many.replace(/= ANY\(\$1::text\[\]\)/g, "= $1")).toEqual(one);
  });
});

describe("parsePullSpec — UIDs are text (#30)", () => {
  const edge = (spec: PullSpec) => parsePullSpec(spec).allowedEdges[0];

  it("takes _via as UID text and keeps it as text", () => {
    const parsed = parsePullSpec({ parts: { _via: "1190", _array: true } });
    expect(parsed.root.children[0].via).toBe("1190");
    expect(parsed.allowedEdges[0].relTypeUid).toBe("1190");
    expect(parsed.allowedEdges[0].relTypeUids).toEqual(["1190"]);
  });

  // The one place a spec's UID is read: a JSON number from an older caller
  // becomes its digits here, and is text everywhere after.
  it("reads a _via written as a JSON number as the same UID text", () => {
    const asNumber = edge({ parts: { _via: 1190 as any } });
    const asText = edge({ parts: { _via: "1190" } });
    expect(asNumber).toEqual(asText);
    expect(typeof asNumber.relTypeUid).toBe("string");
  });

  it("reads _type as [relation UID, kind UID], numbers or text alike", () => {
    const fromNumbers = parsePullSpec({
      width: { _via: "1727", _type: [1225, 1000000146] as any },
    });
    const fromText = parsePullSpec({
      width: { _via: "1727", _type: ["1225", "1000000146"] },
    });
    expect(fromNumbers.root.children[0].type).toEqual(["1225", "1000000146"]);
    expect(fromText.root.children[0].type).toEqual(["1225", "1000000146"]);
    // the classification edge it adds is keyed by text too
    expect(fromNumbers.allowedEdges).toEqual(fromText.allowedEdges);
  });

  it("reads the root's own _type, for push", () => {
    expect(parsePullSpec({ _type: [1225, 520116] as any }).rootType).toEqual([
      "1225",
      "520116",
    ]);
    expect(parsePullSpec({}).rootType).toBeUndefined();
  });

  it("takes a # number UID, and writes it quoted into the SQL", () => {
    const parsed = parsePullSpec({ value: { _via: "#34E-1" } });
    expect(parsed.allowedEdges[0].relTypeUid).toBe("#34E-1");
    const sql = buildPullQuery(parsed.allowedEdges, parsed.maxDepth);
    expect(sql).toContain(`'#34E-1', ARRAY['#34E-1']::text[]`);
    expect(sql).not.toMatch(/bigint/i);
  });

  it("refuses a _via that isn't a UID, saying what it got", () => {
    for (const bad of [
      undefined,
      null,
      0,
      -5,
      1.5,
      "0",
      "007",
      "part of",
      {},
    ]) {
      expect(() => parsePullSpec({ parts: { _via: bad as any } })).toThrow(
        /Node 'parts' requires a _via: the UID of a relation/,
      );
    }
  });

  it("refuses a _type whose parts aren't UIDs", () => {
    expect(() =>
      parsePullSpec({
        width: { _via: "1727", _type: ["1225", "table"] as any },
      }),
    ).toThrow(/Node 'width': _type must be \[relation UID, kind UID\]/);
  });

  it("orders the rows by fact UID as a UID, not as text", () => {
    const parsed = parsePullSpec({ next: { _via: "1388" } });
    const sql = buildPullQuery(parsed.allowedEdges, parsed.maxDepth);
    expect(sql).toMatch(/ORDER BY path, .*length\(fact_uid\)/);
  });
});
