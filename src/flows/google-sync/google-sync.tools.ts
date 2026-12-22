import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { McpToolRegistry } from '../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../platform/mcp/registration.tools.js';
import { GoogleSyncService } from './google-sync.service.js';

@Injectable()
export class GoogleSyncTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly sync: GoogleSyncService,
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
        name: 'retry_google_sync',
        description: "Push an appointment to the artist's Google calendar again, after its googleSyncStatus shows `push_failed`.",
        input: { appointmentId: z.string().min(1) },
        effect: 'write',
      },
      ({ appointmentId }) => this.sync.retry(appointmentId),
    );
  }
}
