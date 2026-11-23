import { Module } from '@nestjs/common';
import { HebcalModule } from '../../integrations/hebcal/hebcal.module.js';
import { ClosuresController } from './closures.controller.js';
import { ClosuresService } from './closures.service.js';
import { TimeBlocksController } from './time-blocks.controller.js';
import { TimeBlocksService } from './time-blocks.service.js';

@Module({
  imports: [HebcalModule],
  controllers: [ClosuresController, TimeBlocksController],
  providers: [ClosuresService, TimeBlocksService],
  exports: [ClosuresService, TimeBlocksService],
})
export class ClosuresModule {}
