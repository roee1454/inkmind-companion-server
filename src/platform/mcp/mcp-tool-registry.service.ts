import { Injectable } from '@nestjs/common';
import type { McpToolSet } from './registration.tools.js';

/**
 * Tool sets that other flows add to the MCP server at startup. Flows may not import each other (rulebook 1), so a flow
 * whose tools need its own services (the simulated customers of the WhatsApp webhook) adds them here instead.
 */
@Injectable()
export class McpToolRegistry {
  private readonly sets: McpToolSet[] = [];

  add(set: McpToolSet): void {
    this.sets.push(set);
  }

  all(): readonly McpToolSet[] {
    return this.sets;
  }
}
