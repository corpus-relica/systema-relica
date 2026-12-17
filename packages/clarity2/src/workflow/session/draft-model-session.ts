import type {
  DraftEntity,
  ModellingModelType,
  ModellingPayload,
} from "@relica/types";
import type {
  DraftModelState,
  DraftRecord,
  ProcedureFrame,
} from "../types/session-model.types";
import { Uid, draftId, isDraftId } from "@relica/types";

/**
 * The entities a session is defining (#1163): the root frame's subject and
 * each child procedure's new entity. A draft has an id of the session's own,
 * negative text ("-1", "-2", …, #31: `draftId`, never a UID); its payload
 * refers to another draft with a `{draft: id}` marker (`DraftMarker`). Its
 * payload is kept once its procedure is done, and it becomes a real entity
 * only at commit.
 *
 * A draft lives while something refers to it: a frame on the stack defining
 * it, a field value, or another live draft's payload. `prune` drops the rest,
 * so going back past a child, discarding it, or overwriting the field it
 * filled needs no bookkeeping of its own.
 *
 * Operates on plain data (`DraftModelState`) so the session can be saved.
 */
export class DraftModelSession {
  constructor(private readonly state: DraftModelState) {}

  static empty(): DraftModelState {
    return { uidCounter: 0, completedCounter: 0, records: [] };
  }

  get records(): DraftRecord[] {
    return this.state.records;
  }

  /** Allocate a draft's id: "-1", "-2", … never a UID, never reused. */
  allocateUid(): Uid {
    this.state.uidCounter += 1;
    return draftId(this.state.uidCounter);
  }

  /** Start a draft for a frame that is about to define it. */
  create(input: {
    name: string;
    category: string;
    procedureId: string;
    payloadType: ModellingModelType;
    createdByFrameId: string;
  }): DraftRecord {
    const record: DraftRecord = {
      uid: this.allocateUid(),
      complete: false,
      ...input,
    };
    this.state.records.push(record);
    return record;
  }

  get(uid: Uid): DraftRecord | undefined {
    return this.state.records.find((record) => record.uid === uid);
  }

  rename(uid: Uid, name: string): void {
    const record = this.get(uid);
    if (record) record.name = name;
  }

  /**
   * Its procedure is done: keep its payload, and the frame's values so it
   * can be reopened. Done again after an edit, it keeps its first place.
   */
  complete(
    uid: Uid,
    payload: ModellingPayload,
    frameValues?: Pick<ProcedureFrame, "fieldValues" | "skippedStepIds">,
  ): void {
    const record = this.get(uid);
    if (!record) throw new Error(`Unknown draft ${uid}`);
    record.payload = payload;
    record.complete = true;
    if (frameValues) record.frameValues = structuredClone(frameValues);
    if (record.completedSeq === undefined) {
      this.state.completedCounter += 1;
      record.completedSeq = this.state.completedCounter;
    }
  }

  /**
   * Completed drafts, each after the drafts its payload refers to (a reopened
   * draft can come to use one that finished after it), otherwise in the
   * order they finished. `except`: drafts whose payload is being redone.
   */
  completed(except: ReadonlySet<Uid> = new Set()): DraftRecord[] {
    const done = this.state.records
      .filter(
        (record) =>
          record.complete && record.payload && !except.has(record.uid),
      )
      .sort((a, b) => (a.completedSeq ?? 0) - (b.completedSeq ?? 0));
    const byUid = new Map(done.map((record) => [record.uid, record]));
    const ordered: DraftRecord[] = [];
    const placed = new Set<Uid>();
    const visiting = new Set<Uid>();
    const place = (record: DraftRecord) => {
      if (placed.has(record.uid) || visiting.has(record.uid)) return;
      visiting.add(record.uid);
      for (const ref of draftUidsIn(record.payload)) {
        const child = byUid.get(ref);
        if (child && child.uid !== record.uid) place(child);
      }
      visiting.delete(record.uid);
      placed.add(record.uid);
      ordered.push(record);
    };
    done.forEach(place);
    return ordered;
  }

  /**
   * Drop every draft that nothing live refers to. `roots` are the draft UIDs
   * the frames refer to (their subjects and field values); a kept draft keeps
   * the drafts its own payload refers to. Returns the UIDs dropped.
   */
  prune(roots: Iterable<Uid>): Uid[] {
    const live = new Set<Uid>();
    const visit = (uid: Uid) => {
      if (live.has(uid)) return;
      const record = this.get(uid);
      if (!record) return;
      live.add(uid);
      for (const ref of draftUidsIn(record.payload)) visit(ref);
    };
    for (const uid of roots) visit(uid);
    const dropped = this.state.records
      .filter((record) => !live.has(record.uid))
      .map((record) => record.uid);
    this.state.records = this.state.records.filter((record) =>
      live.has(record.uid),
    );
    return dropped;
  }

  /** The wire view: no payloads. */
  summaries(): DraftEntity[] {
    return this.state.records.map(
      ({ uid, name, category, procedureId, createdByFrameId, complete }) => ({
        uid,
        name,
        category,
        procedureId,
        createdByFrameId,
        complete,
      }),
    );
  }
}

/**
 * A draft referred to in a payload the session keeps (never on the wire):
 * `{draft: "-1"}`. A marker rather than the bare id, so a typed value that
 * looks like one ("-1" as a number's text) is never taken for a draft (#31).
 */
export interface DraftMarker {
  draft: Uid;
}

export const isDraftMarker = (value: unknown): value is DraftMarker =>
  !!value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).length === 1 &&
  isDraftId((value as DraftMarker).draft);

/** Every draft marker in a value: the ids of the drafts it refers to. */
export function draftUidsIn(value: unknown): Uid[] {
  if (isDraftMarker(value)) return [value.draft];
  if (Array.isArray(value)) return value.flatMap(draftUidsIn);
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(draftUidsIn);
  }
  return [];
}
