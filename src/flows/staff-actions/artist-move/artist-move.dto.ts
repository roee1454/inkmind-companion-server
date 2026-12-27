import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { appointmentSchema } from '../../../domain/appointments/appointments.dto.js';
import { projectDetailsSchema } from '../../../domain/projects/projects.dto.js';

/**
 * Whether the customer heard of the move: `not_asked` when staff left the switch off; `window_closed` after
 * WhatsApp's 24 hours (only a template reaches them then, and there is none for this); `no_conversation` for a
 * customer who never wrote; `blocked` for a blocked one; `failed` when WhatsApp refused the message.
 */
export const CUSTOMER_TOLD = ['sent', 'not_asked', 'window_closed', 'no_conversation', 'blocked', 'failed'] as const;
export type CustomerTold = (typeof CUSTOMER_TOLD)[number];

const move = {
  /** The artist who takes it. */
  staffId: z.string().min(1),
  /** Staff know the artist is not free then (outside their hours, another booking) and move it anyway; the appointment is marked as an exception. */
  allowException: z.boolean().default(false),
  /** Send the customer a short WhatsApp message with the new artist's name. */
  notifyCustomer: z.boolean().default(false),
};

export const moveAppointmentToArtistSchema = z.object({
  ...move,
  /** Another time in the same step; left out, the appointment keeps its time. */
  startTime: z.iso.datetime({ offset: true }).optional(),
  /** The project goes to the artist too: they manage it, and its next sessions are booked with them. */
  moveProject: z.boolean().default(false),
});

export const appointmentMovedToArtistSchema = z.object({
  appointment: appointmentSchema,
  projectMoved: z.boolean(),
  customerTold: z.enum(CUSTOMER_TOLD),
});

export const moveProjectToArtistSchema = z.object({
  ...move,
  /** The project's open appointments that are still ahead go to the artist with it. */
  moveAppointments: z.boolean().default(true),
});

export const projectMovedToArtistSchema = z.object({
  project: projectDetailsSchema,
  /** The appointments that went with it. */
  movedAppointmentIds: z.array(z.string()),
  customerTold: z.enum(CUSTOMER_TOLD),
});

export class MoveAppointmentToArtistDto extends createZodDto(moveAppointmentToArtistSchema) {}
export class AppointmentMovedToArtistDto extends createZodDto(appointmentMovedToArtistSchema) {}
export class MoveProjectToArtistDto extends createZodDto(moveProjectToArtistSchema) {}
export class ProjectMovedToArtistDto extends createZodDto(projectMovedToArtistSchema) {}
