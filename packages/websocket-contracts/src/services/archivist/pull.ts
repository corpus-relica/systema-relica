import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { DeleteScopeSchema } from "./delete-scope";
import { uidSchema } from "@relica/types";

/**
 * Pull API request payload schema.
 * Allows arbitrary spec structures while enforcing a numeric root UID.
 */
export const PullFetchMessageSchema = z.object({
  rootUid: uidSchema,
  spec: z.any(),
  visibleCollections: z.array(uidSchema),
});

export type PullFetchMessage = z.infer<typeof PullFetchMessageSchema>;

export const PullFetchRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("pull:fetch"),
  payload: PullFetchMessageSchema,
});

export type PullFetchRequest = z.infer<typeof PullFetchRequestSchema>;

export const PullFetchResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      result: z.any(),
    })
    .optional(),
});

export type PullFetchResponse = z.infer<typeof PullFetchResponseSchema>;

/**
 * What a scaffold is asked: a pull spec, the edited object, and the
 * collections the caller can see. Stored facts and names are looked up only
 * there and among global facts; without the collections it is refused.
 */
export const PushScaffoldMessageSchema = z.object({
  spec: z.any(),
  payload: z.any(),
  visibleCollections: z.array(uidSchema),
  options: z
    .object({
      useUidService: z.boolean().optional(),
      placeholderStart: z.number().optional(),
      placeholderEnd: z.number().optional(),
      rootUid: uidSchema.optional(),
    })
    .optional(),
});

export type PushScaffoldMessage = z.infer<typeof PushScaffoldMessageSchema>;

export const PushScaffoldRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("push:scaffold"),
  payload: PushScaffoldMessageSchema,
});

export type PushScaffoldRequest = z.infer<typeof PushScaffoldRequestSchema>;

export const PushScaffoldResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      object: z.any(),
      facts: z.array(z.any()),
    })
    .optional(),
});

export type PushScaffoldResponse = z.infer<typeof PushScaffoldResponseSchema>;

/**
 * Push Persist request payload schema.
 * Takes fact drafts (typically from scaffold) and persists them to the database.
 */
export const PushPersistMessageSchema = z.object({
  drafts: z.array(z.any()), // Array of PushFactDraft objects
  // Portal's description of the caller (#1102), checked for new facts.
  callerScope: DeleteScopeSchema,
});

export type PushPersistMessage = z.infer<typeof PushPersistMessageSchema>;

export const PushPersistRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("push:persist"),
  payload: PushPersistMessageSchema,
});

export type PushPersistRequest = z.infer<typeof PushPersistRequestSchema>;

export const PushPersistResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      created: z.array(z.any()),
      updated: z.array(z.any()),
      failed: z.array(
        z.object({
          fact: z.any(),
          error: z.string(),
        }),
      ),
    })
    .optional(),
});

export type PushPersistResponse = z.infer<typeof PushPersistResponseSchema>;

export const PullActions = {
  FETCH: "pull:fetch",
} as const;

export const PushActions = {
  SCAFFOLD: "push:scaffold",
  PERSIST: "push:persist",
} as const;

export type PullActionType = (typeof PullActions)[keyof typeof PullActions];
export type PushActionType = (typeof PushActions)[keyof typeof PushActions];
