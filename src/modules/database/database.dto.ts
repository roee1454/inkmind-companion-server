import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const policy = z.enum(['cascade', 'nullify', 'restrict']);

export const impactTargetSchema = z.object({
  collection: z.enum(['customers', 'staff', 'appointments', 'conversations']),
  id: z.string().min(1),
});

export const deleteTargetSchema = z.object({
  collection: z.enum(['customers', 'appointments', 'conversations']),
  id: z.string().min(1),
});

/** Why a delete cannot go ahead right now. Each has its own explanation and next step in the app. */
export const deleteBlockerSchema = z.discriminatedUnion('code', [
  z.object({
    code: z.literal('active_appointments'),
    appointments: z.array(
      z.object({
        id: z.string(),
        startTime: z.iso.datetime(),
        status: z.string(),
        staffName: z.string().nullable(),
      }),
    ),
  }),
  z.object({ code: z.literal('last_owner') }),
  z.object({ code: z.literal('self_delete') }),
  z.object({
    code: z.literal('restricted_relation'),
    /** The table that refuses the delete, e.g. `payments`. */
    collection: z.string(),
    count: z.number().int(),
  }),
]);

export const deleteImpactItemSchema = z.object({
  /** The table whose rows are touched. */
  collection: z.string(),
  policy,
  count: z.number().int(),
});

export const deleteImpactResultSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    label: z.string(),
    items: z.array(deleteImpactItemSchema),
    blockers: z.array(deleteBlockerSchema),
  }),
  z.object({ status: z.literal('not_found') }),
  z.object({ status: z.literal('forbidden') }),
]);

export const deleteResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('deleted'), label: z.string() }),
  z.object({ status: z.literal('not_found') }),
  z.object({ status: z.literal('forbidden') }),
  z.object({ status: z.literal('blocked'), blocker: deleteBlockerSchema }),
]);

export class ImpactTargetDto extends createZodDto(impactTargetSchema) {}
export class DeleteTargetDto extends createZodDto(deleteTargetSchema) {}
/**
 * Documented as flat objects (a class cannot extend a union); the service returns the precise
 * unions below, so `blockers` and `label` are present exactly when `status` says so.
 */
export class DeleteImpactResultDto extends createZodDto(
  z.object({
    status: z.enum(['ok', 'not_found', 'forbidden']),
    label: z.string().optional(),
    items: z.array(deleteImpactItemSchema).optional(),
    blockers: z.array(deleteBlockerSchema).optional(),
  }),
) {}
export class DeleteResultDto extends createZodDto(
  z.object({
    status: z.enum(['deleted', 'not_found', 'forbidden', 'blocked']),
    label: z.string().optional(),
    blocker: deleteBlockerSchema.optional(),
  }),
) {}

export type DeleteBlocker = z.infer<typeof deleteBlockerSchema>;
export type DeleteImpactItem = z.infer<typeof deleteImpactItemSchema>;
export type DeleteImpactResult = z.infer<typeof deleteImpactResultSchema>;
export type DeleteResult = z.infer<typeof deleteResultSchema>;
