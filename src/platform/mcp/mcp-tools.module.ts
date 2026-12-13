import { Global, Module } from '@nestjs/common';
import { McpToolRegistry } from './mcp-tool-registry.service.js';

@Global()
@Module({
  providers: [McpToolRegistry],
  exports: [McpToolRegistry],
})
export class McpToolsModule {}
