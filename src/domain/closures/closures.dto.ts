import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { parseDateOnly } from './closures.rules.js';

const date = z
  .string()
  .refine(
    (v) => parseDateOnly(v) !== null,
    'תאריך חייב להיות בפורמט YYYY-MM-DD',
  );
const reason = z.string().trim().max(200);

export const closureSchema = z.object({
  id: z.string(),
  date: z.string(),
  reason: z.string().nullable(),
  isRecurring: z.boolean(),
  source: z.enum(['manual', 'hebcal']),
  /** Set on the days of a holiday the studio closes for every year; `null` on any other closure. */
  holidayKey: z.string().nullable(),
});

export const createClosureSchema = z.object({
  date,
  reason: reason.optional(),
  isRecurring: z.boolean().default(false),
  source: z.enum(['manual', 'hebcal']).default('manual'),
});

export const createClosuresBatchSchema = z.object({
  items: z.array(createClosureSchema).min(1).max(200),
});
export const updateClosureSchema = z.object({
  date: date.optional(),
  reason: reason.nullable().optional(),
});
export const updateClosureGroupSchema = z.object({
  ids: z.array(z.string()).min(1, 'לפחות מזהה אחד נדרש').max(200),
  reason: reason.nullable(),
});

export const holidaysQuerySchema = z.object({
  /** Also minor holidays and fasts. */
  includeMinor: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

/** One holiday, whatever the year. */
export const holidaySchema = z.object({
  /** Hebcal's year-free id, the same every year (`pesach`, `yom-kippur`). */
  key: z.string(),
  title: z.string(),
  hebrew: z.string(),
  /** First closed day of its next occurrence, `YYYY-MM-DD`. */
  date: z.string(),
  /** Days in a row that occurrence closes the studio. */
  days: z.number().int(),
  minor: z.boolean(),
  /** The studio is closed for this holiday every year. */
  closed: z.boolean(),
});

export const holidayKeyParamSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,60}$/, 'מזהה חג לא תקין'),
});

export class ClosureDto extends createZodDto(closureSchema) {}
export class CreateClosureDto extends createZodDto(createClosureSchema) {}
export class CreateClosuresBatchDto extends createZodDto(
  createClosuresBatchSchema,
) {}
export class UpdateClosureDto extends createZodDto(updateClosureSchema) {}
export class UpdateClosureGroupDto extends createZodDto(
  updateClosureGroupSchema,
) {}
export class HolidaysQueryDto extends createZodDto(holidaysQuerySchema) {}
export class HolidayDto extends createZodDto(holidaySchema) {}
export class HolidayKeyParamDto extends createZodDto(holidayKeyParamSchema) {}
