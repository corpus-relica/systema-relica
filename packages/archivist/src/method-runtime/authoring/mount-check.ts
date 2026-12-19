import { ORIENTATION_EXCEPTIONS, Uid } from "@relica/types";
import type {
  DSLExecutableStep,
  DSLForEachStep,
  DSLIfStep,
  MethodSide,
  ParsedMethodDSL,
} from "../method-runtime.types";

export interface SelfRelation {
  relUid: Uid;
  side: "lh" | "rh";
}

export interface DeclaredRole {
  uid: Uid;
  name: string;
  definedOn: Uid;
}

export interface MountCheckLookups {
  requiredRoles(
    relUid: Uid,
  ): Promise<{ role1: DeclaredRole | null; role2: DeclaredRole | null }>;
  canPlay(kindUid: Uid, roleUid: Uid): Promise<boolean>;
  lineageOf(uid: Uid): Promise<Uid[]>;
}

export interface MountCheckResult {
  reasons: string[];
  warnings: string[];
}

export const RELATION_ROOT = "2850";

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

export function selfRelations(parsed: ParsedMethodDSL): SelfRelation[] {
  const self = new Set<string>(["$entityUid"]);
  for (const b of parsed.bindings)
    if (b.type === "ref" && b.uidVar === "$entityUid") self.add(b.name);

  const found = new Map<string, SelfRelation>();
  for (const step of allSteps(parsed.steps)) {
    if (step.type !== "fact" && step.type !== "factCapture") continue;
    if (step.relUid.startsWith("$")) continue;
    const relUid = step.relUid;
    if (self.has(step.lhRef)) found.set(`${relUid}|lh`, { relUid, side: "lh" });
    if (self.has(step.rhRef) && step.rhRef !== step.lhRef)
      found.set(`${relUid}|rh`, { relUid, side: "rh" });
  }
  return [...found.values()];
}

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
