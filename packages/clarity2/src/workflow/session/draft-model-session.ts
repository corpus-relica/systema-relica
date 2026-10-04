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

/**
 * The entities a session is defining (#1163): the root frame's subject and
 * each child procedure's new entity. A draft has a negative UID of the
 * session's own; its payload is kept once its procedure is done, and it
 * becomes a real entity only at commit.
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

  /** Allocate a draft UID: -1, -2, … never a real (positive) one. */
  allocateUid(): number {
    this.state.uidCounter -= 1;
    return this.state.uidCounter;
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

  get(uid: number): DraftRecord | undefined {
    return this.state.records.find((record) => record.uid === uid);
  }

  rename(uid: number, name: string): void {
    const record = this.get(uid);
    if (record) record.name = name;
  }

  /**
   * Its procedure is done: keep its payload, and the frame's values so it
   * can be reopened. Done again after an edit, it keeps its first place.
   */
  complete(
    uid: number,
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
  completed(except: ReadonlySet<number> = new Set()): DraftRecord[] {
    const done = this.state.records
      .filter(
        (record) =>
          record.complete && record.payload && !except.has(record.uid),
      )
      .sort((a, b) => (a.completedSeq ?? 0) - (b.completedSeq ?? 0));
    const byUid = new Map(done.map((record) => [record.uid, record]));
    const ordered: DraftRecord[] = [];
    const placed = new Set<number>();
    const visiting = new Set<number>();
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
  prune(roots: Iterable<number>): number[] {
    const live = new Set<number>();
    const visit = (uid: number) => {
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

/** Every negative number in a value: the draft UIDs it refers to. */
export function draftUidsIn(value: unknown): number[] {
  if (typeof value === "number") return value < 0 ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(draftUidsIn);
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(draftUidsIn);
  }
  return [];
}
