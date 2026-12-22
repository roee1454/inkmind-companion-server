import { Module } from '@nestjs/common';
import { AnthropicCostClient } from '../../integrations/anthropic/cost-report.client.js';
import { UsdRateClient } from '../../integrations/fx/usd-rate.client.js';
import { WhatsAppPricingClient } from '../../integrations/whatsapp/pricing-analytics.client.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WhatsAppModule } from '../whatsapp/whatsapp.module.js';
import { CostsController } from './costs.controller.js';
import { CostsService } from './costs.service.js';
import { SimulationRuns } from './simulation-runs/simulation-runs.service.js';
import { CostsSyncService } from './sync/sync.service.js';

@Module({
  imports: [SettingsModule, WhatsAppModule],
  controllers: [CostsController],
  providers: [CostsService, CostsSyncService, AnthropicCostClient, WhatsAppPricingClient, UsdRateClient, SimulationRuns],
  exports: [SimulationRuns],
})
export class CostsModule {}
