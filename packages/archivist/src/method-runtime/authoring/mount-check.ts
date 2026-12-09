import { ORIENTATION_EXCEPTIONS, Uid } from "@relica/types";
import type {
  DSLExecutableStep,
  DSLForEachStep,
  DSLIfStep,
  MethodSide,
  ParsedMethodDSL,
} from "../method-runtime.types";

/**
 * Where a method may be mounted (#1327, the rule of #1271/#1302): a method
 * that writes the thing it is called on into a relation belongs on a kind
 * whose things can play that relation's role. Mounted on a broader kind it is
 * offered to things that can't (a chair offered "drives"), and Submit refuses
 * what it writes for them.
 *
 * Checked only for the individuals' side (2069) and only when the body writes
 * `self` into a relation (operator, #1327): a pure reader, or a method that
 * only calls others, has no role to read off, and a kind-side method (1727)
 * is about the kind, while roles are played by individuals.
 */

/** A relation `self` is written into, and on which side of the fact step. */
export interface SelfRelation {
  relUid: Uid;
  side: "lh" | "rh";
}

/** A role as the relation's closest declaration gives it. */
export interface DeclaredRole {
  uid: Uid;
  name: string;
  /** The relation (it or a supertype) that declares it. */
  definedOn: Uid;
}

export interface MountCheckLookups {
  /** The relation's role 1 and role 2, closest declaration first (#841). */
  requiredRoles(
    relUid: Uid,
  ): Promise<{ role1: DeclaredRole | null; role2: DeclaredRole | null }>;
  /** Whether things of `kindUid` can play `roleUid` (Submit's own test). */
  canPlay(kindUid: Uid, roleUid: Uid): Promise<boolean>;
  /** The relation and its supertypes. */
  lineageOf(uid: Uid): Promise<Uid[]>;
}

export interface MountCheckResult {
  reasons: string[];
  warnings: string[];
}

/** The top relation: a role declared only there can be played by anything. */
export const RELATION_ROOT = "2850";

/** The spine and the naming relations aren't about what a thing can do. */
const NOT_CHECKED: Uid[] = ["1146", "1225", "1726"];
const NAME_RELATIONS = "1980";

function* allSteps(steps: DSLExecutableStep[]): Generator<DSLExecutableStep> {
  for (const step of steps) {
    yield step;
    if (step.type === "if") yield* allSteps((step as DSLIfStep).body);
    else if (step.type === "for_each")
      yield* allSteps((step as DSLForEachStep).body);
  }
}

/**
 * The relations a body writes `self` into: fact steps (captured or not) with
 * a literal relation UID and, on one side, a binding of the called thing
 * (`let $self = $entityUid.$entityName`, under any name). A relation given by
 * a parameter (`relateTo`) can't be known before the call, so it is left out.
 */
export function selfRelations(parsed: ParsedMethodDSL): SelfRelation[] {
  const self = new Set<string>(["$entityUid"]);
  for (const b of parsed.bindings)
    if (b.type === "ref" && b.uidVar === "$entityUid") self.add(b.name);

  const found = new Map<string, SelfRelation>();
  for (const step of allSteps(parsed.steps)) {
    if (step.type !== "fact" && step.type !== "factCapture") continue;
    // A relation given by a parameter (`$relationUid`) isn't known here.
    if (step.relUid.startsWith("$")) continue;
    const relUid = step.relUid;
    if (self.has(step.lhRef)) found.set(`${relUid}|lh`, { relUid, side: "lh" });
    // A name fact relates a thing to itself; one side says it all.
    if (self.has(step.rhRef) && step.rhRef !== step.lhRef)
      found.set(`${relUid}|rh`, { relUid, side: "rh" });
  }
  return [...found.values()];
}

/**
 * Which role the left side of a fact step plays. Methods write facts with
 * role 1 on the left (#1124), except for 5138 and its subtypes, stored with
 * role 2 on the left (`ORIENTATION_EXCEPTIONS`, retired by #969).
 */
function roleOfSide(side: "lh" | "rh", lineage: Uid[]): 1 | 2 {
  const roleTwoFirst = ORIENTATION_EXCEPTIONS.some(
    (e) =>
      e.kind === "stored-role-2-first" &&
      (lineage[0] === e.relation ||
        (e.subtypes && lineage.includes(e.relation))),
  );
  const left: 1 | 2 = roleTwoFirst ? 2 : 1;
  return side === "lh" ? left : left === 1 ? 2 : 1;
}

/**
 * Checks one mount of a parsed body. `reasons` refuse the mount; `warnings`
 * don't: a relation that declares no role of its own below the top relation
 * (2850's relator/related, which anything may play) passes any kind, so the
 * check says so instead of passing it silently.
 */
export async function checkMount(
  lookups: MountCheckLookups,
  mount: { kindUid: Uid; kindName?: string; side: MethodSide },
  parsed: ParsedMethodDSL,
): Promise<MountCheckResult> {
  const result: MountCheckResult = { reasons: [], warnings: [] };
  if (mount.side !== "individual") return result;

  const kind = mount.kindName
    ? `${mount.kindName} (${mount.kindUid})`
    : `kind ${mount.kindUid}`;

  for (const { relUid, side } of selfRelations(parsed)) {
    if (NOT_CHECKED.includes(relUid)) continue;
    const lineage = await lookups.lineageOf(relUid);
    const relLineage = lineage.length > 0 ? lineage : [relUid];
    if (relLineage.includes(NAME_RELATIONS)) continue;

    const roleNumber = roleOfSide(side, relLineage);
    const roles = await lookups.requiredRoles(relUid);
    const role = roleNumber === 1 ? roles.role1 : roles.role2;
    if (!role) {
      result.warnings.push(
        `Relation ${relUid} declares no role ${roleNumber}, so the mount on ${kind} can't be checked against it`,
      );
      continue;
    }
    if (role.definedOn === RELATION_ROOT) {
      result.warnings.push(
        `Relation ${relUid} declares no role ${roleNumber} of its own, only '${role.name}' of relation ${RELATION_ROOT}, which anything may play: any kind passes the mount check for it`,
      );
      continue;
    }
    if (!(await lookups.canPlay(mount.kindUid, role.uid))) {
      result.reasons.push(
        `Things of ${kind} can't play '${role.name}' (${role.uid}), role ${roleNumber} of relation ${relUid}, which this method writes them into: mount it on a kind that can`,
      );
    }
  }
  return result;
}
