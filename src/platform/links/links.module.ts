import { Global, Module } from '@nestjs/common';
import { AppLinksService } from './app-links.service.js';

@Global()
@Module({ providers: [AppLinksService], exports: [AppLinksService] })
export class LinksModule {}
