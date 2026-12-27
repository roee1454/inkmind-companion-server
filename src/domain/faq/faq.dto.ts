import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** A place on the map, sent to the customer as a WhatsApp pin after the answer (BC-178). */
export const faqLocationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  name: z.string().min(1),
  address: z.string().min(1),
});
export type FaqLocation = z.infer<typeof faqLocationSchema>;

export const faqSchema = z.object({
  id: z.string(),
  question: z.string(),
  answer: z.string(),
  /** The pin sent with the answer, or null. */
  location: faqLocationSchema.nullable(),
});

export const faqInputSchema = z.object({
  question: z.string().trim().min(1, 'שאלה חובה').max(500),
  answer: z.string().trim().min(1, 'תשובה חובה').max(5000),
  /** Left out, the pin stays as it is; null removes it. */
  location: faqLocationSchema.nullable().optional(),
});

export class FaqDto extends createZodDto(faqSchema) {}
export class FaqInputDto extends createZodDto(faqInputSchema) {}
