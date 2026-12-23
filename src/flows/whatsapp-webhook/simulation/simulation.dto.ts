import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { startRunSchema } from '../../../domain/costs/simulation-runs/simulation-runs.rules.js';

export const simulatedMessageSchema = z
  .object({
    /** A `+999…` number: the simulated customer. The same number continues the same conversation. */
    phone: z.string().min(1),
    /** The customer's WhatsApp profile name; only read on their first message. */
    name: z.string().max(100).optional(),
    text: z.string().max(4096).default(''),
    /** Send a photo (a 1×1 picture) with `text` as its caption. */
    image: z.boolean().default(false),
    /** Seconds to wait for the bot's answer. */
    waitSeconds: z.number().int().min(0).max(240).default(120),
  })
  .refine((v) => v.image || v.text.trim(), 'text or image is required');

export class SimulatedMessageDto extends createZodDto(simulatedMessageSchema) {}

export class StartSimulationRunDto extends createZodDto(startRunSchema) {}
