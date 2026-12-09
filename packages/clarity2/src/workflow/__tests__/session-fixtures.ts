import { jest } from "@jest/globals";
import type { EntityRef, ReadContext } from "@relica/types";
import { ProcedureRegistry } from "../session/procedure-registry";
import { registerGellishProcedures } from "../session/procedures";
import { ModellingRuntime, SessionCaller } from "../session/modelling-runtime";
import { InMemorySessionStore } from "../session/session-store";
import { StepContextResolver } from "../session/step-context-resolver";
import { SessionPreviewer } from "../session/session-previewer";
import { SemanticQueryService } from "../session/semantic-query.service";
import type { PayloadWriter } from "../session/materialize";
import { Uid } from "@relica/types";

/** Shared fakes for the modelling session specs (#1157). */

export const SCOPE: ReadContext = {
  visibleCollections: ["1000000000", "132042"],
};

export const caller = (
  userId = "7",
  kind: "user" | "agent" = "user",
): SessionCaller => ({
  actor: { userId, kind },
  readContext: SCOPE,
});

export const kg = (uid: Uid, name: string): EntityRef => ({
  uid,
  name,
  isDraft: false,
});

/**
 * A writer that turns any payload into one fact per referenced UID, so a spec
 * can see which UIDs (temps included) reached the batch.
 */
export function fakeWriter(errors: string[] = []) {
  const models: any[] = [];
  const writer: PayloadWriter & { models: any[] } = {
    models,
    writeModel: jest.fn(async (model: any) => {
      models.push(JSON.parse(JSON.stringify(model)));
      const facts = [
        {
          lh_object_uid: model.uid,
          lh_object_name: model.name,
          rel_type_uid: "1146",
          rel_type_name: "is a specialization of",
          rh_object_uid: model.supertypes?.[0] ?? 0,
          rh_object_name: "supertype",
          collection_uid: model.meta?.collection?.uid,
        },
      ];
      for (const row of model.defining_components ?? []) {
        facts.push({
          lh_object_uid: row.part,
          lh_object_name: `part ${row.part}`,
          rel_type_uid: "5519",
          rel_type_name: "is by definition a possible part of a",
          rh_object_uid: model.uid,
          rh_object_name: model.name,
          collection_uid: model.meta?.collection?.uid,
        });
      }
      return { facts, validation: { errors, warnings: [] } };
    }) as any,
  };
  return writer;
}

export function fakeChecker() {
  return {
    checkFacts: jest.fn(async () => ({
      status: "checked" as const,
      valid: true,
      validationErrors: [],
    })),
  };
}

export function fakeKg() {
  return {
    executeGEL: jest.fn(
      async (_patterns: string[], _matchVar: number, _scope: ReadContext) =>
        [] as EntityRef[],
    ),
  };
}

export function setup(
  options: { writer?: PayloadWriter; now?: () => Date } = {},
) {
  const registry = new ProcedureRegistry();
  registerGellishProcedures(registry);
  const writer = options.writer ?? fakeWriter();
  const checker = fakeChecker();
  const graph = fakeKg();
  const ancestors = { getAncestors: jest.fn(async () => [] as Uid[]) };
  const store = new InMemorySessionStore();
  const runtime = new ModellingRuntime(
    registry,
    store,
    new StepContextResolver(new SemanticQueryService(graph, ancestors)),
    new SessionPreviewer(writer, checker),
    options.now,
  );
  return { runtime, registry, writer, checker, graph, ancestors, store };
}
