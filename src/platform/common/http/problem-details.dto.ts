import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ERROR_CODES } from '../errors/error-catalogue.js';

/** RFC 9457 error body. `code` is one of the catalogued machine codes the app switches on; `title` is for people. */
export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.enum(ERROR_CODES),
  detail: z.string().optional(),
  instance: z.string(),
  /** Field-level problems, present when `code` is `validation_failed`. */
  errors: z
    .array(z.object({ path: z.string(), message: z.string() }))
    .optional(),
});

export type ProblemDetails = z.infer<typeof problemDetailsSchema>;

export class ProblemDetailsDto extends createZodDto(problemDetailsSchema) {}
