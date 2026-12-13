import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { BookingsTools } from './tools/bookings.tools.js';
import { ConversationsTools } from './tools/conversations.tools.js';
import { CustomersTools } from './tools/customers.tools.js';
import { StudioTools } from './tools/studio.tools.js';
import { McpToolRegistry } from '../../platform/mcp/mcp-tool-registry.service.js';
import type { McpToolSet } from '../../platform/mcp/registration.tools.js';

const SERVER_INFO = { name: 'inkmind', version: '1.0.0' };

/** Builds the MCP server of one request: the tools exist for that request's member only. */
@Injectable()
export class McpServerService {
  private readonly toolSets: McpToolSet[];

  constructor(
    customers: CustomersTools,
    bookings: BookingsTools,
    studio: StudioTools,
    conversations: ConversationsTools,
    private readonly registry: McpToolRegistry,
  ) {
    this.toolSets = [customers, bookings, studio, conversations];
  }

  create(actor: AuthUser): McpServer {
    const server = new McpServer(SERVER_INFO, {
      instructions:
        'Tools for the INKMIND tattoo studio. Times are ISO instants (UTC); the studio timezone is in the studio settings. Customer-facing text is Hebrew.',
    });
    for (const set of [...this.toolSets, ...this.registry.all()])
      set.register(server, actor);
    return server;
  }
}
