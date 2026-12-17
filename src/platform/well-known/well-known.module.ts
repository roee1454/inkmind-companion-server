import { Module } from '@nestjs/common';
import { IconsController } from './icons.controller.js';
import { WellKnownController } from './well-known.controller.js';

@Module({ controllers: [WellKnownController, IconsController] })
export class WellKnownModule {}
