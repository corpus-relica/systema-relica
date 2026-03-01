/**
 * TempUIDManager — Simple counter for temporary UIDs.
 * Used to assign UIDs to new concepts before they're persisted.
 * Ported from old clarity-core UIDManager.ts.
 */
export class TempUIDManager {
  private currentId = 0;

  getNextUID(): number {
    this.currentId += 1;
    return this.currentId;
  }

  reset(): void {
    this.currentId = 0;
  }
}
