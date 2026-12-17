import type { Uid } from "@relica/types";
import {
  CREATE_DENIED_MESSAGE,
  DeleteScope,
} from "@relica/websocket-contracts";
import { classifyDeleteAccess } from "./delete-access";
import { libraryDenial } from "./library";

/**
 * Fact-create authorization (#1102).
 *
 * Portal describes the caller from the session (the DeleteScope shape) and
 * the rule is decided here, at the mutation, for every create path. It is
 * the delete rule unchanged: a user writes only to their own default
 * collection; an admin to any collection they can see, and global (NULL).
 * A collection the caller cannot see is refused like one they may not write
 * to, with one opaque message.
 *
 * A `null` scope means an internal caller not acting for a user (seeding,
 * method definitions); it is never accepted over the wire.
 */

/** Thrown on any denial. The message names no fact or collection. */
export class CreateDeniedError extends Error {
  constructor() {
    super(CREATE_DENIED_MESSAGE);
    this.name = "CreateDeniedError";
  }
}

/** Throws unless the caller may write every fact into its collection. */
export function assertCreateAccess(
  facts: Array<{ collection_uid?: Uid | null }>,
  scope: DeleteScope | null,
): void {
  for (const fact of facts) {
    if (classifyDeleteAccess(fact?.collection_uid, scope) !== "allowed") {
      throw (
        libraryDenial(fact, scope, "A fact it would write") ??
        new CreateDeniedError()
      );
    }
  }
}

/** Facts written without a language are English: one default, no picker. */
export const DEFAULT_LANGUAGE = { uid: "910036", name: "English" } as const;
