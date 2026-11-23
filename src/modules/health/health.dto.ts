import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const healthSchema = z.object({
  status: z.literal('ok'),
  database: z.enum(['up', 'down']),
  time: z.iso.datetime(),
});

export class HealthDto extends createZodDto(healthSchema) {}
