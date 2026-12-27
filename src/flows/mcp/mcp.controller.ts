import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../../platform/common/auth/public.decorator.js';
import type { McpActor } from '../../platform/mcp/registration.tools.js';
import { McpServerService } from './mcp-server.service.js';
import { McpTokenGuard } from './mcp-token.guard.js';

/**
 * The MCP endpoint (streamable HTTP, stateless: one server and transport per request, so nothing is kept between
 * calls and any instance can answer). Not part of the OpenAPI document: MCP clients discover tools through the protocol.
 */
@ApiExcludeController()
@Public()
@UseGuards(McpTokenGuard)
@Controller('mcp')
export class McpController {
  constructor(private readonly servers: McpServerService) {}

  @Post()
  @HttpCode(200)
  async handle(
    @Req() request: Request & { user: McpActor },
    @Res() response: Response,
  ): Promise<void> {
    const server = this.servers.create(request.user);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    response.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response, request.body);
  }

  /** Stateless: there is no stream to open and no session to end. */
  @Get()
  @Delete()
  notAllowed(@Res() response: Response): void {
    response
      .status(405)
      .set('Allow', 'POST')
      .json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed.' },
        id: null,
      });
  }
}
