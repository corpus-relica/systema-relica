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

/** Archivist's dry run of a batch (#1105): never throws. */
export interface FactChecker {
  checkFacts(
    facts: any[],
    visibleCollections?: Uid[],
  ): Promise<SessionFactCheck>;
}

/**
 * What a commit would write now (#1162): every payload of the session
 * through the same writers, checks and Archivist dry run as the Modelling
 * forms, in one batch (#1163).
 */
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
