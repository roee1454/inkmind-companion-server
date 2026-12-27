import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CustomersService } from '../../../domain/customers/customers.service.js';
import { blacklistCustomerSchema, createCustomerSchema, customersQuerySchema, updateCustomerSchema } from '../../../domain/customers/customers.dto.js';
import {
  defineTool,
  type McpActor,
  type McpToolSet,
} from '../../../platform/mcp/registration.tools.js';

/** The customers of the studio, as this member sees them in the app. */
@Injectable()
export class CustomersTools implements McpToolSet {
  constructor(private readonly customers: CustomersService) {}

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      {
        name: 'list_customers',
        description:
          "Search customers by name, email or phone. Returns the customers this member may see, with a cursor for the next page. `blacklisted: \"true\"` gives the studio's blacklist: customers marked after a bad experience, each with the reason in `blacklist`.",
        input: customersQuerySchema.shape,
        effect: 'read',
      },
      (query) => this.customers.list(query, actor),
    );
    defineTool(
      server,
      actor,
      {
        name: 'get_customer',
        description: 'One customer by id. `blacklist` is set when the studio marked them after a bad experience: they are still served, and a person should know before a decision is made for them.',
        input: { id: z.string().min(1) },
        effect: 'read',
      },
      ({ id }) => this.customers.get(id, actor),
    );
    defineTool(
      server,
      actor,
      {
        name: 'create_customer',
        description: 'Add a customer by phone number. Nothing is written to them; start_conversation does that.',
        input: createCustomerSchema.shape,
        effect: 'write',
      },
      (dto) => this.customers.create(dto),
    );
    defineTool(
      server,
      actor,
      {
        name: 'update_customer',
        description: "Change a customer's details. Only the fields sent change; an empty text clears a field.",
        input: { customerId: z.string().min(1), ...updateCustomerSchema.shape },
        effect: 'write',
      },
      ({ customerId, ...dto }) => this.customers.update(customerId, dto, actor),
    );
    defineTool(
      server,
      actor,
      {
        name: 'blacklist_customer',
        description:
          "Put a customer on the studio's blacklist, or change why they are on it: `no_show` did not come to an appointment, `abusive` cursed or insulted, `unpleasant` was unpleasant to deal with, `other` needs a note saying what happened. It is a warning mark for staff: the customer is still answered and booked, and is told nothing. block_customer is the tool that stops answering a customer.",
        input: { customerId: z.string().min(1), ...blacklistCustomerSchema.shape },
        effect: 'write',
      },
      ({ customerId, ...dto }) => this.customers.blacklist(customerId, dto, actor),
    );
    defineTool(
      server,
      actor,
      {
        name: 'remove_customer_from_blacklist',
        description: "Take a customer off the studio's blacklist: the warning mark and its note are removed.",
        input: { customerId: z.string().min(1) },
        effect: 'write',
      },
      ({ customerId }) => this.customers.unblacklist(customerId, actor),
    );
  }
}
