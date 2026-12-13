import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import {
  createWhatsAppClient,
  type WhatsAppClient,
} from '../../integrations/whatsapp/whatsapp.client.js';
import { WhatsAppConfig } from './whatsapp-config.service.js';
import { skipSimulatedSends } from './simulated.client.js';

/**
 * Where every send to WhatsApp starts. A class of its own (not a function call inside each service) so
 * tests replace it with a fake that records what would be sent.
 */
@Injectable()
export class WhatsAppGateway {
  constructor(private readonly config: WhatsAppConfig) {}

  isConfigured(): boolean {
    const settings = this.config.settings();
    return (
      this.config.simulationEnabled() ||
      Boolean(settings?.phoneNumberId && settings.accessToken)
    );
  }

  /** A client for the configured account; 409 when the studio has not set the credentials up. */
  client(): WhatsAppClient {
    const settings = this.config.settings();
    const simulated = this.config.simulationEnabled();
    if (!simulated && (!settings?.phoneNumberId || !settings.accessToken)) {
      throw domainError('whatsapp_not_configured');
    }
    const client = createWhatsAppClient({
      // Simulation without credentials: only sends to simulated numbers work, and they never leave the server.
      phoneNumberId: settings?.phoneNumberId || 'simulation',
      accessToken: settings?.accessToken || 'simulation',
      businessAccountId: settings?.businessAccountId || undefined,
      graphUrl: this.config.graphUrl(),
    });
    return simulated ? skipSimulatedSends(client) : client;
  }
}
