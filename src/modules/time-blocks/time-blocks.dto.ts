import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const instant = z.iso.datetime({ offset: true });

export const timeBlockSchema = z.object({
  id: z.string(),
  staffId: z.string(),
  startTime: z.iso.datetime(),
  endTime: z.iso.datetime(),
  reason: z.string().nullable(),
  createdById: z.string().nullable(),
  createdAt: z.iso.datetime(),
  /** Active appointments of the artist inside the block: the block does not move them. */
  conflictingAppointments: z.number().int(),
});

export const createTimeBlockSchema = z
  .object({
    staffId: z.string().min(1),
    startTime: instant,
    endTime: instant,
    reason: z.string().trim().max(200).optional(),
  })
  .refine((b) => new Date(b.endTime) > new Date(b.startTime), {
    message: 'סוף החסימה חייב להיות אחרי ההתחלה',
    path: ['endTime'],
  });

export const timeBlocksQuerySchema = z.object({
  staffId: z.string().optional(),
  from: instant.optional(),
  to: instant.optional(),
});

export class TimeBlockDto extends createZodDto(timeBlockSchema) {}
export class CreateTimeBlockDto extends createZodDto(createTimeBlockSchema) {}
export class TimeBlocksQueryDto extends createZodDto(timeBlocksQuerySchema) {}
