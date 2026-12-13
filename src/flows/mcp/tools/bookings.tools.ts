import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { appointmentsQuerySchema } from '../../../domain/appointments/appointments.dto.js';
import { AppointmentsService } from '../../../domain/appointments/appointments.service.js';
import { PaymentsService } from '../../../domain/payments/payments.service.js';
import { openProjectsQuerySchema } from '../../../domain/projects/projects.dto.js';
import { ProjectReadService } from '../../../domain/projects/project-read.service.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import {
  defineTool,
  type McpToolSet,
} from '../../../platform/mcp/registration.tools.js';

/** Appointments, projects and what was paid for them. */
@Injectable()
export class BookingsTools implements McpToolSet {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly projects: ProjectReadService,
    private readonly payments: PaymentsService,
  ) {}

  register(server: McpServer, actor: AuthUser): void {
    defineTool(
      server,
      {
        name: 'list_appointments',
        description:
          'Appointments, newest first. Filter by time range (ISO instants), artist, customer or project.',
        input: appointmentsQuerySchema.shape,
        effect: 'read',
      },
      (query) => this.appointments.list(query),
    );
    defineTool(
      server,
      {
        name: 'get_appointment',
        description: 'One appointment by id.',
        input: { id: z.string().min(1) },
        effect: 'read',
      },
      ({ id }) => this.appointments.get(id),
    );
    defineTool(
      server,
      {
        name: 'list_open_projects',
        description: 'The open projects of one customer.',
        input: openProjectsQuerySchema.shape,
        effect: 'read',
      },
      (query) => this.projects.listOpen(query),
    );
    defineTool(
      server,
      {
        name: 'get_project',
        description:
          'A project with its stage, quote, sessions and history, by id.',
        input: { id: z.string().min(1) },
        effect: 'read',
      },
      ({ id }) => this.projects.details(id, actor),
    );
    defineTool(
      server,
      {
        name: 'get_project_finance',
        description:
          "A project's appointments, payments (deposits, payments, refunds) and balance.",
        input: { projectId: z.string().min(1) },
        effect: 'read',
      },
      ({ projectId }) => this.payments.finance(projectId),
    );
  }
}
