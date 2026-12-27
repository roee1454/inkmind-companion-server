import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { TATTOO_STYLES } from '../../booking-requests/booking-requests.rules.js';
import { ANALYTICS_PERIODS } from './analytics.rules.js';
import { ANALYTICS_SOURCES, STOP_POINTS } from './inquiry.rules.js';

const count = z.number().int().nonnegative();

export const analyticsQuerySchema = z.object({
  period: z.enum(ANALYTICS_PERIODS).default('30d'),
  /** Counts the test customers of the simulation too (numbers starting +999): for a development server, where there is nobody else. */
  includeSimulated: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
export class AnalyticsQueryDto extends createZodDto(analyticsQuerySchema) {}

const tally = { inquiries: count, booked: count };
const sourceTally = z.object({ source: z.enum(ANALYTICS_SOURCES), ...tally });

export const analyticsDtoSchema = z.object({
  period: z.object({ from: z.iso.datetime(), to: z.iso.datetime(), days: z.number().int().positive() }),
  /** New customers of the period: each one is an inquiry, followed to where it stands today. */
  inquiries: count,
  /** Test customers left out of every number here. */
  simulatedExcluded: count,
  /** How many inquiries reached each point. `quoted` and `reserved` are counted on their own: a consultation is booked with no estimate. */
  journey: z.object({ asked: count, quoted: count, reserved: count, booked: count }),
  /** Most inquiries first; `other` and `unknown` last. */
  sources: z.array(sourceTally),
  /** The known source that turns most of its inquiries into appointments; null while no source has enough inquiries to tell. */
  bestSource: sourceTally.nullable(),
  /** The inquiries with no confirmed appointment: where they stopped (biggest first), then `waiting_studio` and `in_progress`. */
  stops: z.array(z.object({ stop: z.enum(STOP_POINTS), count })),
  /** `staffId` and `name` null: the customer had no preference. */
  artists: z.array(z.object({ staffId: z.string().nullable(), name: z.string().nullable(), ...tally })),
  styles: z.array(z.object({ style: z.enum([...TATTOO_STYLES, 'unspecified']), inquiries: count })),
});
export class AnalyticsDto extends createZodDto(analyticsDtoSchema) {}

export const sourceLinksDtoSchema = z.object({
  /** The studio's WhatsApp number, digits only; null when it cannot be read (WhatsApp not connected). */
  phone: z.string().nullable(),
  links: z.array(
    z.object({
      source: z.enum(ANALYTICS_SOURCES),
      /** The message the link opens WhatsApp with; the source is read back from it. */
      text: z.string(),
      url: z.url().nullable(),
    }),
  ),
});
export class SourceLinksDto extends createZodDto(sourceLinksDtoSchema) {}
