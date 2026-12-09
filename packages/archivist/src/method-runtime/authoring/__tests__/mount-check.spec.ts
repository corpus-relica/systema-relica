import { parseMethodDSL } from "../../dsl/method-dsl-parser";
import {
  checkMount,
  MountCheckLookups,
  RELATION_ROOT,
  selfRelations,
} from "../mount-check";

// #1327: a method that writes `self` into a relation is mounted on a kind
// whose things can play that relation's role.
describe("mount check", () => {
  const DRIVES = "9001"; // role 1 driver (only persons), role 2 driven
  const LOCATED_IN = "9002"; // under 5138: stored located (role 2) first
  const VAGUE = "9003"; // declares nothing below 2850
  const PERSON = "990010";
  const CHAIR = "40018";

  const lookups: MountCheckLookups = {
    requiredRoles: async (rel) =>
      rel === VAGUE
        ? {
            role1: { uid: "4729", name: "relator", definedOn: RELATION_ROOT },
            role2: { uid: "4824", name: "related", definedOn: RELATION_ROOT },
          }
        : {
            role1: {
              uid: "1",
              name: rel === DRIVES ? "driver" : "location",
              definedOn: rel,
            },
            role2: {
              uid: "2",
              name: rel === DRIVES ? "driven" : "located",
              definedOn: rel,
            },
          },
    canPlay: async (kind, role) =>
      role === "1" ? kind === PERSON : kind === CHAIR || kind === PERSON,
    lineageOf: async (uid) =>
      uid === LOCATED_IN ? [LOCATED_IN, "5138", "4668", "2850"] : [uid, "2850"],
  };

  const body = (lines: string) =>
    parseMethodDSL(`let $self = $entityUid.$entityName
let $other = $otherUid.$otherName
${lines}`);

  it("finds where self is written, by any binding name, in nested bodies", () => {
    expect(
      selfRelations(
        parseMethodDSL(`let $me = $entityUid.$entityName
let $o = $otherUid.$otherName
let $rel = $relUid.$relName
if: $o exists
  let $f = $o > ${DRIVES} > $me
$me > $rel > $o
$me > 1225 > $o`),
      ),
    ).toEqual([
      { relUid: DRIVES, side: "rh" },
      { relUid: "1225", side: "lh" },
    ]);
  });

  it("refuses a kind that can't play the role, naming kind, role and relation", async () => {
    const r = await checkMount(
      lookups,
      { kindUid: CHAIR, kindName: "chair", side: "individual" },
      body(`$self > ${DRIVES} > $other`),
    );
    expect(r.reasons).toEqual([
      `Things of chair (${CHAIR}) can't play 'driver' (1), role 1 of relation ${DRIVES}, which this method writes them into: mount it on a kind that can`,
    ]);
  });

  it("passes a kind that can", async () => {
    const r = await checkMount(
      lookups,
      { kindUid: PERSON, side: "individual" },
      body(`$self > ${DRIVES} > $other`),
    );
    expect(r).toEqual({ reasons: [], warnings: [] });
  });

  it("reads the right-hand side as role 2", async () => {
    const r = await checkMount(
      lookups,
      { kindUid: CHAIR, side: "individual" },
      body(`$other > ${DRIVES} > $self`),
    );
    expect(r.reasons).toEqual([]);
  });

  it("reads 5138 and its subtypes located (role 2) first", async () => {
    const r = await checkMount(
      lookups,
      { kindUid: CHAIR, side: "individual" },
      body(`$self > ${LOCATED_IN} > $other`),
    );
    expect(r.reasons).toEqual([]);
  });

  it("warns, without refusing, when only 2850's roles apply", async () => {
    const r = await checkMount(
      lookups,
      { kindUid: CHAIR, side: "individual" },
      body(`$self > ${VAGUE} > $other`),
    );
    expect(r.reasons).toEqual([]);
    expect(r.warnings).toEqual([
      `Relation ${VAGUE} declares no role 1 of its own, only 'relator' of relation 2850, which anything may play: any kind passes the mount check for it`,
    ]);
  });

  it("checks nothing for a kind-side mount, a reader, the spine or names", async () => {
    const spy = { ...lookups, canPlay: jest.fn(lookups.canPlay) };
    for (const [side, lines] of [
      ["kind", `$self > ${DRIVES} > $other`],
      ["individual", `let $xs = query: $self > ${DRIVES} > *\nreturn $xs`],
      ["individual", `$self > 1146 > $other\n$other > 1225 > $self`],
      ["individual", `$self > 1981 > $self [lhName=$n]`],
    ] as const) {
      const r = await checkMount(
        {
          ...spy,
          lineageOf: async (uid) => (uid === "1981" ? ["1981", "1980"] : [uid]),
        },
        { kindUid: CHAIR, side },
        body(lines),
      );
      expect(r).toEqual({ reasons: [], warnings: [] });
    }
    expect(spy.canPlay).not.toHaveBeenCalled();
  });
});
