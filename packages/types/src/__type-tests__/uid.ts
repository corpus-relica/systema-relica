/**
 * Compile-time checks for the UID type (#26). They run with
 * `yarn workspace @relica/types type-check` (tsc --noEmit); the build
 * excludes this directory. Each `@ts-expect-error` line must fail to
 * compile: if it ever compiles, tsc reports the unused directive.
 */
import type { z } from "zod";
import type { Uid, uidSchema } from "..";

export const digits: Uid = "730000";
export const numberUid: Uid = "#34E-1";

// A number is not a Uid:
// @ts-expect-error a UID is text, never a number
export const fromNumber: Uid = 730000;

// Comparing a Uid with a number is a compile error (TS2367), not a silent
// false at run time:
export const compare = (uid: Uid, n: number): boolean =>
  // @ts-expect-error a Uid and a number have no overlap
  uid === n;

// What the schema parses is text too:
// @ts-expect-error uidSchema's output is a string
export const parsed: z.infer<typeof uidSchema> = 1;

// A UID list holds text:
// @ts-expect-error a Uid[] can't hold numbers
export const list: Uid[] = [730000];
