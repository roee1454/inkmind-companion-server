import { Controller, Get, Header, StreamableFile } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Public } from '../common/auth/public.decorator.js';

const read = (name: string): Buffer =>
  readFileSync(join(import.meta.dirname, 'icons', name));
const CACHE = 'public, max-age=86400';

/**
 * The app's icon at the host root. AI apps and browsers show it next to the connector: some read the MCP server's
 * `icons`, others fetch `/favicon.ico` of the host. Outside `/v1` (see `app.setup.ts`); not part of the API contract.
 */
@ApiExcludeController()
@Public()
@Controller()
export class IconsController {
  private readonly small = read('icon-192.png');
  private readonly large = read('icon-512.png');

  @Get('favicon.ico')
  @Header('Content-Type', 'image/png')
  @Header('Cache-Control', CACHE)
  favicon(): StreamableFile {
    return new StreamableFile(this.small);
  }

  @Get('icon-192.png')
  @Header('Content-Type', 'image/png')
  @Header('Cache-Control', CACHE)
  icon192(): StreamableFile {
    return new StreamableFile(this.small);
  }

  @Get('icon-512.png')
  @Header('Content-Type', 'image/png')
  @Header('Cache-Control', CACHE)
  icon512(): StreamableFile {
    return new StreamableFile(this.large);
  }
}
