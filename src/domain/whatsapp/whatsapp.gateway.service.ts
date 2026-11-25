import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import {
  createWhatsAppClient,
  type WhatsAppClient,
} from '../../integrations/whatsapp/whatsapp.client.js';
import { WhatsAppConfig } from './whatsapp-config.service.js';

/**
 * Where every send to WhatsApp starts. A class of its own (not a function call inside each service) so
 * tests replace it with a fake that records what would be sent.
 */
@Injectable()
export class WhatsAppGateway {
  constructor(private readonly config: WhatsAppConfig) {}

  isConfigured(): boolean {
    const settings = this.config.settings();
    return Boolean(settings?.phoneNumberId && settings.accessToken);
  }

  /** A client for the configured account; 409 when the studio has not set the credentials up. */
  client(): WhatsAppClient {
    const settings = this.config.settings();
    if (!settings?.phoneNumberId || !settings.accessToken) {
      throw domainError(
        409,
        'whatsapp_not_configured',
        'WhatsApp לא מוגדר: חסרים משתני הסביבה WHATSAPP_PHONE_NUMBER_ID או WHATSAPP_ACCESS_TOKEN.',
      );
    }
    return createWhatsAppClient({
      phoneNumberId: settings.phoneNumberId,
      accessToken: settings.accessToken,
      businessAccountId: settings.businessAccountId || undefined,
      graphUrl: this.config.graphUrl(),
    });
  }
}
