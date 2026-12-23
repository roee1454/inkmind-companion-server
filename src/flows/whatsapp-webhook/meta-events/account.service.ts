import { Injectable, Logger } from '@nestjs/common';
import type { WhatsAppInboundEvent } from '../../../integrations/whatsapp/whatsapp.types.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { WordingReview } from '../../../domain/whatsapp/templates/review.service.js';
import { WhatsAppErrorLog } from '../../../domain/whatsapp/whatsapp-error-log.service.js';
import { accountNotice, isAccountField } from './meta-events.rules.js';

type AccountEvent = Extract<WhatsAppInboundEvent, { kind: 'account' }>;

/**
 * Changes Meta reports about the account, its templates and the number's quality (a template paused or moved to
 * marketing, the number flagged, a violation). Kept in the WhatsApp error log, and staff are told about the ones that
 * stop messages from arriving (BC-078). Needs the fields subscribed on the Meta app's webhook.
 */
@Injectable()
export class AccountChangeService {
  private readonly logger = new Logger(AccountChangeService.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly errors: WhatsAppErrorLog,
    private readonly wordings: WordingReview,
  ) {}

  async report(event: AccountEvent): Promise<void> {
    if (!isAccountField(event.field)) return;
    const details = Object.entries(event.details)
      .map(([k, v]) => `${k}=${v}`)
      .join(', ');
    await this.errors.log('webhook_processing', `${event.field}${event.event ? ` ${event.event}` : ''}: ${details}`);
    // A wording staff sent from the app has its own answer: what Meta decided, and what customers get now (BC-101).
    if (await this.wordings.fromWebhook(event)) return;
    const notice = accountNotice(event);
    if (!notice) return;
    await this.notifications
      .create({ ...notice, link: '/settings/whatsapp' })
      .catch((error: unknown) => this.logger.warn(`account notice failed: ${String(error)}`));
  }
}
