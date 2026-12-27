import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { appointmentsQuerySchema, createAppointmentSchema, updateAppointmentSchema } from '../../../domain/appointments/appointments.dto.js';
import { AppointmentsService } from '../../../domain/appointments/appointments.service.js';
import { CloseSessionService } from '../../../domain/appointments/close-session/close-session.service.js';
import { closeSessionSchema } from '../../../domain/payments/payments.dto.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';

const appointmentId = z.string().min(1).describe('The appointment (list_appointments).');

/** Appointments: what is booked, and the bookings, moves, cancellations and closings staff make in the app. */
@Injectable()
export class AppointmentsTools implements McpToolSet {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly closing: CloseSessionService,
  ) {}

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      {
        name: 'list_appointments',
        description: 'Appointments, newest first. Filter by time range (ISO instants), artist, customer or project.',
        input: appointmentsQuerySchema.shape,
        effect: 'read',
      },
      (query) => this.appointments.list(query),
    );
    defineTool(
      server,
      actor,
      { name: 'get_appointment', description: 'One appointment by id.', input: { id: z.string().min(1) }, effect: 'read' },
      ({ id }) => this.appointments.get(id),
    );
    defineTool(
      server,
      actor,
      {
        name: 'create_appointment',
        description:
          'Book an appointment by hand, as staff do in the calendar. A project is created unless `projectId` continues one. A `confirmed` one ahead is told to the customer on WhatsApp, when they have a conversation. For a time a customer already asked for, answer their card with approve_booking instead, so the bot carries on.',
        // BC-174: an assistant says how long this job takes; the API's default is never its guess.
        input: { ...createAppointmentSchema.shape, durationMinutes: createAppointmentSchema.shape.durationMinutes.unwrap() },
        effect: 'customer',
      },
      (dto) => this.appointments.create(dto),
    );
    defineTool(
      server,
      actor,
      {
        name: 'update_appointment',
        description:
          'Edit an appointment, move it, or change its status. Only the fields sent change. `status: confirmed` tells the customer it is booked. `status: cancelled` cancels for the studio: the customer gets an apology with other times. `status: no_show` marks that they did not come (blacklist_customer then marks the customer for staff, when the studio wants that). Moving the time does not tell the customer: do that with send_message. A new `staffId` is refused with `artist_not_available` when that artist is not free then; to hand it to another artist with the project, or with a message to the customer, use move_appointment_to_artist. A session is completed only through close_session.',
        input: { appointmentId, ...updateAppointmentSchema.shape },
        effect: 'customer',
      },
      ({ appointmentId: id, ...dto }) => this.appointments.update(id, dto, actor),
    );
    defineTool(
      server,
      actor,
      {
        name: 'close_session',
        description:
          'Close a tattoo session that took place: the final price (or `chargeWaived` with a null price) and what was paid on the spot. Deposits paid earlier are already counted (get_project_finance). `completesProject` when it was the last session.',
        input: { appointmentId, ...closeSessionSchema.shape },
        effect: 'customer',
      },
      ({ appointmentId: id, ...dto }) => this.closing.closeSession(id, dto, actor),
    );
    defineTool(
      server,
      actor,
      {
        name: 'move_appointment_to_project',
        description: "File an appointment under another project of the same customer, or under a new project of its own (`projectId: 'new'`).",
        input: { appointmentId, projectId: z.string().min(1).describe("A project id, or 'new'.") },
        effect: 'write',
      },
      ({ appointmentId: id, projectId }) => this.appointments.moveToProject(id, projectId, actor),
    );
  }
}
