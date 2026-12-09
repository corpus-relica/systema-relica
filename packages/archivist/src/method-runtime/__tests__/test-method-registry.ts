import { MethodDefinition, MethodSide } from "../method-runtime.types";
import { Uid } from "@relica/types";

/**
 * In-memory registry for tests that need to register method definitions
 * inline (not from the graph). Exposes the same async API as the real
 * MethodRegistry so it can be passed to MethodRuntimeService. A method is
 * registered for one side (#1304: the kind itself, or its individuals) or,
 * by default, both.
 */
export class TestMethodRegistry {
  private readonly store = new Map<
    number,
    Map<string, { method: MethodDefinition; sides: MethodSide[] }>
  >();

  register(method: MethodDefinition, side: MethodSide | "both" = "both"): void {
    let kindMethods = this.store.get(method.kindUid);
    if (!kindMethods) {
      kindMethods = new Map();
      this.store.set(method.kindUid, kindMethods);
    }
    kindMethods.set(method.name, {
      method,
      sides: side === "both" ? ["kind", "individual"] : [side],
    });
  }

  async lookup(
    kindUid: Uid,
    methodName: string,
    side?: MethodSide,
  ): Promise<MethodDefinition | undefined> {
    const entry = this.store.get(kindUid)?.get(methodName);
    return entry && (!side || entry.sides.includes(side))
      ? entry.method
      : undefined;
  }

  async listForKind(
    kindUid: Uid,
    side?: MethodSide,
  ): Promise<MethodDefinition[]> {
    const kindMethods = this.store.get(kindUid);
    if (!kindMethods) return [];
    return Array.from(kindMethods.values())
      .filter((e) => !side || e.sides.includes(side))
      .map((e) => e.method);
  }
}
