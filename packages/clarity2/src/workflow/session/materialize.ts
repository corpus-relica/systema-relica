import { createHash } from "crypto";
import {
  checkModellingPayload,
  type CollectionRef,
  type ModellingPayload,
  type PreviewFact,
} from "@relica/types";
import { DraftRef, withDrafts } from "../../foundation/core/drafts/draft-scope";
import { MAX_TEMP_UID } from "../../domains/kind-definition";
import { draftUidsIn } from "./draft-model-session";

/**
 * A session's payloads as one batch of facts (#1163): THE commit boundary.
 *
 * Each payload is a draft's (the root's or a completed child's), with draft
 * UIDs (negative) wherever it refers to another draft. Here every draft gets
 * a temporary UID in Archivist's range (1–99), each payload goes through its
 * writer with the drafts it refers to known by name and category
 * (`withDrafts`), and the facts join one batch, so Archivist allocates the
 * real UIDs for all of them together at submit.
 *
 * A writer numbers its own new entities (a new aspect, a new value) after
 * its payload's `uid`, so each payload starts where the previous one's
 * numbers ended. Payloads come children first. A child may also refer to
 * the kind it is being defined for, further up the stack (#1157); then a
 * first pass measures how many numbers each payload uses and a second
 * writes with every draft's number known.
 *
 * This is the one function to change when drafts get reserved real UIDs
 * instead (#1158).
 */

/** What a writer answers for one payload. */
export interface WrittenModel {
  facts: any[];
  validation: { errors: string[]; warnings: string[] };
}

export interface PayloadWriter {
  writeModel(model: any, visibleCollections: number[]): Promise<WrittenModel>;
}

export interface SessionModel {
  /** The draft UID the payload defines (its `uid`, still negative). */
  draftUid: number;
  name: string;
  category: string;
  /** What it is, for messages: "Kind of Aspect". */
  label: string;
  payload: ModellingPayload;
}

export interface MaterializedSession {
  /** The payloads as they were written, draft UIDs replaced by temps. */
  payloads: ModellingPayload[];
  facts: PreviewFact[];
  errors: string[];
  warnings: string[];
  /** Draft UID → temp UID. */
  temps: Map<number, number>;
}

/**
 * The preview key: these exact payloads, whatever collection they are written
 * to. A commit is refused when the key it was shown no longer matches.
 */
export function previewKey(models: SessionModel[]): string {
  const content = models.map((m) => {
    const { meta: _meta, ...rest } = m.payload as any;
    return rest;
  });
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export async function materializeSession(
  models: SessionModel[],
  writer: PayloadWriter,
  options: { visibleCollections: number[]; collection?: CollectionRef },
): Promise<MaterializedSession> {
  let pass = await writeInOrder(models, writer, options, null);
  if (!refersForward(models)) return pass.session;
  // A draft refers to one written after it (#1157: a child picking the kind
  // it is being defined for). Number every payload from the sizes measured,
  // and write again until the sizes hold.
  for (let attempt = 0; attempt < 3; attempt++) {
    const plan = planFrom(models, pass.blocks);
    const next = await writeInOrder(models, writer, options, plan);
    if (sameSizes(models, next.blocks, pass.blocks)) return next.session;
    pass = next;
  }
  throw new Error(
    "Couldn't number this session's new things consistently; try going back a step",
  );
}

interface Block {
  base: number;
  used: number;
}

/** Does a payload refer to a draft written after it? */
function refersForward(models: SessionModel[]): boolean {
  const written = new Set<number>();
  for (const model of models) {
    written.add(model.draftUid);
    if (draftUidsIn(model.payload).some((uid) => !written.has(uid)))
      return true;
  }
  return false;
}

/** Each payload's first number, the payloads one after another. */
function planFrom(
  models: SessionModel[],
  blocks: Map<number, Block>,
): Map<number, number> {
  const plan = new Map<number, number>();
  let next = 1;
  for (const model of models) {
    const block = blocks.get(model.draftUid)!;
    plan.set(model.draftUid, next);
    next += block.used - block.base + 1;
  }
  return plan;
}

function sameSizes(
  models: SessionModel[],
  a: Map<number, Block>,
  b: Map<number, Block>,
): boolean {
  return models.every((model) => {
    const x = a.get(model.draftUid)!;
    const y = b.get(model.draftUid)!;
    return x.used - x.base === y.used - y.base;
  });
}

/**
 * Write the payloads in order. With a `plan`, each payload starts at its
 * planned number and every draft's number is known up front.
 */
async function writeInOrder(
  models: SessionModel[],
  writer: PayloadWriter,
  options: { visibleCollections: number[]; collection?: CollectionRef },
  plan: Map<number, number> | null,
): Promise<{ session: MaterializedSession; blocks: Map<number, Block> }> {
  const temps = new Map<number, number>();
  const drafts = new Map<number, DraftRef>();
  const payloads: ModellingPayload[] = [];
  const facts: PreviewFact[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const several = models.length > 1;
  /** Aspect temp → its new values by lower-case name → value temp. */
  const valuesOf = new Map<number, Map<string, number>>();
  let next = 1;
  const blocks = new Map<number, Block>();

  const draftRef = (model: SessionModel): DraftRef => ({
    name: model.name,
    category: model.category,
    nature: "kind",
    supertypes: ((model.payload as any).supertypes ?? []).filter(
      (uid: number) => uid > MAX_TEMP_UID,
    ),
  });
  // With a plan, every draft is known before the first payload is written.
  const otherBases = new Set<number>();
  if (plan) {
    for (const model of models) {
      const base = plan.get(model.draftUid)!;
      temps.set(model.draftUid, base);
      drafts.set(base, draftRef(model));
      otherBases.add(base);
    }
  }

  for (const model of models) {
    const base = plan?.get(model.draftUid) ?? next;
    temps.set(model.draftUid, base);
    // Without a plan, a reference to a draft written later (one still being
    // defined further up the stack) reads as the payload itself: this pass
    // only measures how many numbers each payload uses.
    const payload: any = mapDraftUids(model.payload, (uid) => {
      const temp = temps.get(uid);
      if (temp !== undefined) return temp;
      if (plan) {
        throw new Error(
          `${model.name || model.label} refers to something not in this session`,
        );
      }
      return base;
    });
    payload.uid = base;
    payload.meta = {
      ...(payload.meta ?? {}),
      collection: options.collection ?? { uid: 0, name: "" },
    };
    reuseDraftValues(payload, valuesOf);
    drafts.set(base, draftRef(model));

    // The writers read the payload as typed: its shape is checked first,
    // as the form preview does (#1106).
    const shape = checkModellingPayload(payload);
    if (shape.status === "invalid") {
      errors.push(
        ...shape.problems.map(
          (problem) =>
            `${model.label} "${model.name || "unnamed"}": ${problem}`,
        ),
      );
      payloads.push(payload);
      blocks.set(model.draftUid, { base, used: base });
      next = base + 1;
      continue;
    }
    const written = await withDrafts(new Map(drafts), () =>
      writer.writeModel(payload, options.visibleCollections),
    );
    const prefix = several
      ? `${model.label} "${model.name || "unnamed"}": `
      : "";
    errors.push(...(written.validation.errors ?? []).map((e) => prefix + e));
    warnings.push(
      ...(written.validation.warnings ?? []).map((w) => prefix + w),
    );
    facts.push(...written.facts);
    payloads.push(payload);
    harvestValues(written.facts, drafts, valuesOf);

    // Its own numbers: from its base up, not another draft's (a later one
    // it refers to).
    const used = Math.max(
      base,
      ...written.facts
        .flatMap(tempsIn)
        .filter((t: number) => t >= base && (t === base || !otherBases.has(t))),
    );
    blocks.set(model.draftUid, { base, used });
    next = used + 1;
    if (next > MAX_TEMP_UID + 1) {
      throw new Error(
        "A session can define at most 99 new things (kinds, aspects and values) in one commit",
      );
    }
  }

  return {
    session: { payloads, facts: dedupe(facts), errors, warnings, temps },
    blocks,
  };
}

/** Every number in the payload that is a draft UID, mapped. */
function mapDraftUids(value: unknown, map: (uid: number) => number): unknown {
  if (typeof value === "number") return value < 0 ? map(value) : value;
  if (Array.isArray(value)) return value.map((item) => mapDraftUids(item, map));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        mapDraftUids(item, map),
      ]),
    );
  }
  return value;
}

const tempsIn = (fact: any): number[] =>
  [fact.lh_object_uid, fact.rh_object_uid].filter(
    (uid) => typeof uid === "number" && uid >= 1 && uid <= MAX_TEMP_UID,
  );

/**
 * The same triple from two payloads (e.g. a supertype's discriminating
 * aspect, written by a child and its parent) is written once.
 */
function dedupe(facts: PreviewFact[]): PreviewFact[] {
  const seen = new Set<string>();
  return facts.filter((fact) => {
    const key = `${fact.lh_object_uid}|${fact.rel_type_uid}|${fact.rh_object_uid}|${fact.lh_object_name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * A new value a writer added (`value > 1726 > aspect`, the value a temp)
 * becomes a draft too, so a later payload typing the same value for the same
 * aspect picks it instead of adding it again.
 */
function harvestValues(
  facts: any[],
  drafts: Map<number, DraftRef>,
  valuesOf: Map<number, Map<string, number>>,
): void {
  for (const fact of facts) {
    const lh = fact.lh_object_uid;
    const rh = fact.rh_object_uid;
    if (
      fact.rel_type_uid !== 1726 ||
      !(lh >= 1 && lh <= MAX_TEMP_UID) ||
      !(typeof rh === "number" && rh > 0)
    ) {
      continue;
    }
    const name = String(fact.lh_object_name ?? "").trim();
    drafts.set(lh, { name, category: "aspect", nature: "qualification" });
    const byName = valuesOf.get(rh) ?? new Map<string, number>();
    byName.set(name.toLowerCase(), lh);
    valuesOf.set(rh, byName);
  }
}

/**
 * A defining aspect that types a new value an earlier payload of the
 * session already added to the same aspect kind (e.g. "electric" on
 * "propulsion") picks that value instead of adding it twice.
 */
function reuseDraftValues(
  payload: any,
  valuesOf: Map<number, Map<string, number>>,
): void {
  for (const row of payload.defining_aspects ?? []) {
    const existing = row.newValue
      ? valuesOf
          .get(row.aspect)
          ?.get(String(row.newValue.name).trim().toLowerCase())
      : undefined;
    if (existing) {
      row.value = existing;
      row.newValue = null;
    }
  }
}
