import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import {
  createWhatsAppClient,
  type WhatsAppClient,
} from '../../integrations/whatsapp/whatsapp.client.js';
import {
  createTemplateManagementClient,
  type TemplateManagementClient,
} from '../../integrations/whatsapp/template-management.client.js';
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

  /** Whether the account's templates can be read and changed: that needs the business account, not only the number. */
  managesTemplates(): boolean {
    const settings = this.config.settings();
    return Boolean(settings?.accessToken && settings.businessAccountId);
  }

  /** The account's templates on Meta; 409 when the business account is not set up. */
  metaTemplates(): TemplateManagementClient {
    const settings = this.config.settings();
    if (!settings?.accessToken || !settings.businessAccountId) {
      throw domainError(
        'whatsapp_not_configured',
        'אי אפשר לשלוח נוסח לאישור של מטא: חסר מזהה החשבון העסקי (WHATSAPP_BUSINESS_ACCOUNT_ID) או הטוקן.',
      );
    }
    return createTemplateManagementClient({
      phoneNumberId: settings.phoneNumberId,
      accessToken: settings.accessToken,
      businessAccountId: settings.businessAccountId,
      graphUrl: this.config.graphUrl(),
    });
  }
}
