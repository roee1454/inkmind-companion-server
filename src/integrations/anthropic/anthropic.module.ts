import { Module } from '@nestjs/common';
import { ModelProvider } from './model-provider.client.js';
import { SpendCap } from './spend-cap.client.js';

@Module({ providers: [ModelProvider, SpendCap], exports: [ModelProvider] })
export class AnthropicModule {}
