import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const faqSchema = z.object({
  id: z.string(),
  question: z.string(),
  answer: z.string(),
});

export const faqInputSchema = z.object({
  question: z.string().trim().min(1, 'שאלה חובה').max(500),
  answer: z.string().trim().min(1, 'תשובה חובה').max(5000),
});

export class FaqDto extends createZodDto(faqSchema) {}
export class FaqInputDto extends createZodDto(faqInputSchema) {}
