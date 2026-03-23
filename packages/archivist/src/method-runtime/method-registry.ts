import { Injectable, Logger } from '@nestjs/common';
import { MethodDefinition } from './method-runtime.types';

/**
 * Stage 0 method registry: in-memory lookup table mapping
 * kind UIDs to method definitions.
 *
 * Methods are registered at startup and looked up during dispatch.
 * The registry does NOT walk the supertype chain — that is the
 * responsibility of MethodRuntimeService.
 */
@Injectable()
export class MethodRegistry {
  private readonly logger = new Logger(MethodRegistry.name);

  /** kindUid → methodName → MethodDefinition */
  private readonly registry = new Map<number, Map<string, MethodDefinition>>();

  /**
   * Register a method definition for a specific kind.
   * Overwrites any existing method with the same name on the same kind.
   */
  register(method: MethodDefinition): void {
    let kindMethods = this.registry.get(method.kindUid);
    if (!kindMethods) {
      kindMethods = new Map();
      this.registry.set(method.kindUid, kindMethods);
    }
    kindMethods.set(method.name, method);
    this.logger.log(
      `Registered method "${method.name}" on kind ${method.kindUid}`,
    );
  }

  /**
   * Look up a single method by kind UID and name.
   * Returns undefined if no method is registered for this kind+name.
   */
  lookup(kindUid: number, methodName: string): MethodDefinition | undefined {
    return this.registry.get(kindUid)?.get(methodName);
  }

  /**
   * List all methods registered directly on a specific kind.
   */
  listForKind(kindUid: number): MethodDefinition[] {
    const kindMethods = this.registry.get(kindUid);
    if (!kindMethods) return [];
    return Array.from(kindMethods.values());
  }
}
