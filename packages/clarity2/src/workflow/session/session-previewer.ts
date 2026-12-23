import type {
  CollectionRef,
  ReadContext,
  SessionFactCheck,
  SessionPreview,
} from "@relica/types";
import {
  MaterializedSession,
  PayloadWriter,
  SessionModel,
  materializeSession,
  previewKey,
} from "./materialize";
import { Uid } from "@relica/types";

export interface FactChecker {
  checkFacts(
    facts: any[],
    visibleCollections: Uid[],
  ): Promise<SessionFactCheck>;
}

export class SessionPreviewer {
  constructor(
    private readonly writer: PayloadWriter,
    private readonly checker: FactChecker,
  ) {}

  async preview(
    models: SessionModel[],
    readContext: ReadContext,
    collection?: CollectionRef,
  ): Promise<{ preview: SessionPreview; materialized?: MaterializedSession }> {
    const key = previewKey(models);
    let materialized: MaterializedSession;
    try {
      materialized = await materializeSession(models, this.writer, {
        visibleCollections: readContext.visibleCollections,
        collection,
      });
    } catch (error) {
      return {
        preview: {
          key,
          facts: [],
          errors: [error instanceof Error ? error.message : String(error)],
          warnings: [],
        },
      };
    }
    const factCheck = materialized.facts.length
      ? await this.checker.checkFacts(
          materialized.facts,
          readContext.visibleCollections,
        )
      : undefined;
    return {
      preview: {
        key,
        facts: materialized.facts,
        errors: materialized.errors,
        warnings: materialized.warnings,
        ...(factCheck ? { factCheck } : {}),
      },
      materialized,
    };
  }
}
