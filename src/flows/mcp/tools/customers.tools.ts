import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CustomersService } from '../../../domain/customers/customers.service.js';
import { customersQuerySchema } from '../../../domain/customers/customers.dto.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import {
  defineTool,
  type McpToolSet,
} from '../../../platform/mcp/registration.tools.js';

@Injectable()
export class CustomersTools implements McpToolSet {
  constructor(private readonly customers: CustomersService) {}

  register(server: McpServer, actor: AuthUser): void {
    defineTool(
      server,
      {
        name: 'list_customers',
        description:
          'Search customers by name, email or phone. Returns the customers this member may see, with a cursor for the next page.',
        input: customersQuerySchema.shape,
        effect: 'read',
      },
      (query) => this.customers.list(query, actor),
    );
    defineTool(
      server,
      {
        name: 'get_customer',
        description: 'One customer by id.',
        input: { id: z.string().min(1) },
        effect: 'read',
      },
      ({ id }) => this.customers.get(id, actor),
    );
  }
}
