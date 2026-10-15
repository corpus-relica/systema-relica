import { buildPullQuery, edgesBelow, parsePullSpec } from "../pull.parse";
import { PullSpec } from "../pull.types";

describe("parsePullSpec — _recurse (#1344)", () => {
  const beat: PullSpec = {
    name: { _field: "lh_object_name" },
    kind: { _via: 1225, name: { _field: "rh_object_name" } },
    next: { _via: 1388, _recurse: true },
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
      [0, 1225],
      [0, 1388],
    ]);
  });

  it("takes a positive whole number as the most steps", () => {
    const parsed = parsePullSpec({ next: { _via: 1388, _recurse: 20 } });
    expect(parsed.root.recursion!.recurse).toEqual({ max: 20 });
  });

  it("repeats a nested node: the step's enclosing node is its parent", () => {
    const parsed = parsePullSpec({
      parts: {
        _via: 1190,
        _reverse: true,
        _array: true,
        name: { _field: "lh_object_name" },
        sub: { _via: 1190, _reverse: true, _array: true, _recurse: 3 },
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
    const parsed = parsePullSpec({ next: { _via: 1388, _recurse: false } });
    expect(parsed.recursive).toBe(false);
    expect(parsed.root.recursion).toBeUndefined();
  });

  it.each([0, -1, 2.5, "yes", null])("refuses _recurse: %p", (value) => {
    expect(() =>
      parsePullSpec({ next: { _via: 1388, _recurse: value as any } }),
    ).toThrow(/_recurse must be true or a positive whole number/);
  });

  it("refuses keys of its own beside _recurse", () => {
    expect(() =>
      parsePullSpec({
        next: {
          _via: 1388,
          _recurse: true,
          name: { _field: "rh_object_name" },
        },
      }),
    ).toThrow(
      /repeats the shape of the root and can't have keys of its own: name/,
    );
    expect(() =>
      parsePullSpec({ next: { _via: 1388, _recurse: true, _category: true } }),
    ).toThrow(/keys of its own: _category/);
  });

  it("refuses two _recurse steps on one node", () => {
    expect(() =>
      parsePullSpec({
        next: { _via: 1388, _recurse: true },
        prev: { _via: 1388, _reverse: true, _recurse: true },
      }),
    ).toThrow(/the root has two _recurse nodes \('next' and 'prev'\)/);
  });

  it("refuses repeating a node with _type", () => {
    expect(() =>
      parsePullSpec({
        period: {
          _via: 4872,
          _type: [1225, 2064],
          next: { _via: 1388, _recurse: true },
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
        _via: 1254,
        _reverse: true,
        _array: true,
        kind: { _via: 1225, name: { _field: "rh_object_name" } },
        said: { _via: 4786, words: { _via: 4996 } },
        next: { _via: 1388, _recurse: true },
      },
      other: { _via: 5644 },
    });
    const scene = parsed.root.children[0];
    const below = edgesBelow(parsed.allowedEdges, scene.path);

    expect(
      below.edges.map((e) => [
        e.pathPrefix.map((s) => s.relTypeUid),
        e.relTypeUid,
      ]),
    ).toEqual([
      [[], 1225],
      [[], 4786],
      [[4786], 4996],
      [[], 1388],
    ]);
    expect(below.maxDepth).toBe(2);
    // The originals are untouched.
    expect(parsed.allowedEdges[1].pathPrefix).toHaveLength(1);
  });

  it("keeps the one-root SQL as it was, and anchors on an array for many", () => {
    const parsed = parsePullSpec({ next: { _via: 1388 } });
    const one = buildPullQuery(parsed.allowedEdges, parsed.maxDepth);
    const many = buildPullQuery(parsed.allowedEdges, parsed.maxDepth, "many");

    expect(one).toContain(
      "WHERE (ae.reverse = false AND f.lh_object_uid = $1)\n       OR (ae.reverse = true AND f.rh_object_uid = $1)",
    );
    expect(many).toContain(
      "WHERE (ae.reverse = false AND f.lh_object_uid = ANY($1::bigint[]))\n       OR (ae.reverse = true AND f.rh_object_uid = ANY($1::bigint[]))",
    );
    expect(many.replace(/= ANY\(\$1::bigint\[\]\)/g, "= $1")).toEqual(one);
  });
});
