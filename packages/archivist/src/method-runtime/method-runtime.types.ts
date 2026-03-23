import { type ParamDef } from '@relica/websocket-contracts';
import { FactService } from '../fact/fact.service';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import { CacheService } from '../cache/cache.service';

/**
 * Execution context provided to every method implementation.
 * Gives access to Archivist's core services and the invocation parameters.
 */
export interface MethodContext {
  factService: FactService;
  gellishBaseService: GellishBaseService;
  cacheService: CacheService;
  entityUid: number;
  kindUid: number;
  visibleCollections: number[];
  params: Record<string, unknown>;
}

/**
 * Result returned by a method execution.
 * Matches the MethodInvokeResponse.data shape from websocket-contracts.
 */
export interface MethodResult {
  createdFacts?: number[];
  deletedFacts?: number[];
  entityUid?: number;
  [key: string]: unknown;
}

/**
 * A method definition registered in the runtime.
 */
export interface MethodDefinition {
  name: string;
  kindUid: number;
  params: ParamDef[];
  description?: string;
  execute: (ctx: MethodContext) => Promise<MethodResult>;
}
