import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { appointmentSchema } from '../../../domain/appointments/appointments.dto.js';
import { CUSTOMER_TOLD } from '../../../domain/appointments/move-message/move-message.rules.js';
import { projectDetailsSchema } from '../../../domain/projects/projects.dto.js';

const move = {
  /** The artist who takes it. */
  staffId: z.string().min(1),
  /** Staff know the artist is not free then (outside their hours, another booking) and move it anyway; the appointment is marked as an exception. */
  allowException: z.boolean().default(false),
  /** The customer is told on WhatsApp who the new artist is and asked whether it suits them, unless this is false (BC-199). */
  notifyCustomer: z.boolean().default(true),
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
