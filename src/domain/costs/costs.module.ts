import { Module } from '@nestjs/common';
import { AnthropicModule } from '../../integrations/anthropic/anthropic.module.js';
import { UsdRateClient } from '../../integrations/fx/usd-rate.client.js';
import { WhatsAppPricingClient } from '../../integrations/whatsapp/pricing-analytics.client.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WhatsAppModule } from '../whatsapp/whatsapp.module.js';
import { CostsController } from './costs.controller.js';
import { CostsService } from './costs.service.js';
import { ModelUsageService } from './model-usage/model-usage.service.js';
import { SimulationRuns } from './simulation-runs/simulation-runs.service.js';
import { CostsSyncService } from './sync/sync.service.js';

@Module({
  imports: [AnthropicModule, SettingsModule, WhatsAppModule],
  controllers: [CostsController],
  providers: [CostsService, CostsSyncService, ModelUsageService, WhatsAppPricingClient, UsdRateClient, SimulationRuns],
  exports: [SimulationRuns],
})
export class CostsModule {}
