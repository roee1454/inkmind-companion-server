import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../platform/config/env.schema.js';

export interface WhatsAppSettings {
  phoneNumberId: string;
  accessToken: string;
  verifyToken: string;
  appSecret: string;
  businessAccountId: string;
}

/**
 * The WhatsApp Cloud API credentials. They live only in the environment (never the database or a form):
 * secrets are configured where the server is deployed.
 */
@Injectable()
export class WhatsAppConfig {
  constructor(private readonly config: ConfigService<Env, true>) {}

  /** `null` when nothing is configured at all. */
  settings(): WhatsAppSettings | null {
    const get = (key: keyof Env) =>
      (this.config.get(key, { infer: true }) as string | undefined) ?? '';
    const settings: WhatsAppSettings = {
      phoneNumberId: get('WHATSAPP_PHONE_NUMBER_ID'),
      accessToken: get('WHATSAPP_ACCESS_TOKEN'),
      verifyToken: get('WHATSAPP_WEBHOOK_VERIFY_TOKEN'),
      appSecret: get('WHATSAPP_APP_SECRET'),
      businessAccountId: get('WHATSAPP_BUSINESS_ACCOUNT_ID'),
    };
    return Object.values(settings).some(Boolean) ? settings : null;
  }

  /** `undefined` means Meta's own Graph API. */
  graphUrl(): string | undefined {
    return this.config.get('WHATSAPP_GRAPH_URL', { infer: true });
  }

  /** Whether `/v1/simulation` is on: sends to simulated numbers are skipped, and an unconfigured account still gets a client. */
  simulationEnabled(): boolean {
    return Boolean(this.config.get('SIMULATION_TOKEN', { infer: true }));
  }
}
