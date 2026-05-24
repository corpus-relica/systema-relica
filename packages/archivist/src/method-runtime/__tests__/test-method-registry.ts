import { MethodDefinition } from '../method-runtime.types';

/**
 * In-memory registry for tests that need to register method definitions
 * inline (not from the graph). Exposes the same async API as the real
 * MethodRegistry so it can be passed to MethodRuntimeService.
 */
export class TestMethodRegistry {
  private readonly store = new Map<number, Map<string, MethodDefinition>>();

  register(method: MethodDefinition): void {
    let kindMethods = this.store.get(method.kindUid);
    if (!kindMethods) {
      kindMethods = new Map();
      this.store.set(method.kindUid, kindMethods);
    }
    kindMethods.set(method.name, method);
  }

  async lookup(
    kindUid: number,
    methodName: string,
  ): Promise<MethodDefinition | undefined> {
    return this.store.get(kindUid)?.get(methodName) ?? undefined;
  }

  async listForKind(kindUid: number): Promise<MethodDefinition[]> {
    const kindMethods = this.store.get(kindUid);
    if (!kindMethods) return [];
    return Array.from(kindMethods.values());
  }
}
