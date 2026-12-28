import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { moveAppointmentToArtistSchema, moveProjectToArtistSchema } from './artist-move.dto.js';
import { ArtistMoveService } from './artist-move.service.js';

const CHECK =
  "The artist's calendar is checked first (hours, appointments, time blocks, Google Calendar): `artist_not_available` says what is in the way. Then pick another time (find_free_slots), or send `allowException` only when the studio said to book it anyway.";

/** BC-131: handing an appointment or a whole project to another artist, as staff do in the app. */
@Injectable()
export class ArtistMoveTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly moves: ArtistMoveService,
    private readonly registry: McpToolRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.add(this);
  }

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      {
        name: 'move_appointment_to_artist',
        description: `Hand an appointment to another artist (list_staff), at its own time or at \`startTime\`. ${CHECK} \`moveProject\` gives the artist the project too, so the next sessions are theirs. The customer gets one WhatsApp message with the new artist's name that asks whether it suits them, unless \`notifyCustomer\` is false; \`customerTold\` says whether it reached them.`,
        input: { appointmentId: z.string().min(1).describe('The appointment (list_appointments).'), ...moveAppointmentToArtistSchema.shape },
        effect: 'customer',
      },
      ({ appointmentId, ...dto }) => this.moves.moveAppointment(appointmentId, dto, actor),
    );
    defineTool(
      server,
      actor,
      {
        name: 'move_project_to_artist',
        description: `Hand a whole project to another artist (list_staff): they manage it and the bot books its next sessions with them. Its pending and confirmed appointments that are still ahead go with it, all or none, unless \`moveAppointments\` is false. ${CHECK} The customer gets one WhatsApp message about it, unless \`notifyCustomer\` is false.`,
        input: { projectId: z.string().min(1).describe('The project (list_open_projects, get_project).'), ...moveProjectToArtistSchema.shape },
        effect: 'customer',
      },
      ({ projectId, ...dto }) => this.moves.moveProject(projectId, dto, actor),
    );
  }
}
