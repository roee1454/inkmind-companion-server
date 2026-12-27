import { Module } from '@nestjs/common';
import { ModelMeter } from './model-meter.client.js';
import { ModelProvider } from './model-provider.client.js';
import { SpendCap } from './spend-cap.client.js';

@Module({ providers: [ModelProvider, SpendCap, ModelMeter], exports: [ModelProvider, ModelMeter] })
export class AnthropicModule {}
