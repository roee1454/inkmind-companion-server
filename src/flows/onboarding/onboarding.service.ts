import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { ClosuresService } from '../../domain/closures/closures.service.js';
import { PastChatsService } from '../../domain/conversations/past-chats/past-chats.service.js';
import { FaqService } from '../../domain/faq/faq.service.js';
import { DevicesService } from '../../domain/notifications/devices/devices.service.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import { GoogleCredentialsService } from '../../domain/staff/google-calendar/google-credentials.service.js';
import { StaffService } from '../../domain/staff/staff.service.js';
import { WhatsAppGateway } from '../../domain/whatsapp/whatsapp.gateway.service.js';
import type { OnboardingGapDto, SetupDto } from './onboarding.dto.js';
import {
  dismissCard,
  dismissItem,
  filled,
  findOnboardingGaps,
  parseChecklist,
  setupView,
  stageOf,
  type Checklist,
  type SetupFacts,
  type SetupStepId,
} from './onboarding.rules.js';

/** The first-run wizard for the signed-in owner, and the studio setup steps that follow it. */
@Injectable()
export class OnboardingService {
  constructor(
    private readonly settings: SettingsService,
    private readonly staff: StaffService,
    private readonly calendars: GoogleCredentialsService,
    private readonly whatsapp: WhatsAppGateway,
    private readonly faq: FaqService,
    private readonly closures: ClosuresService,
    private readonly devices: DevicesService,
    private readonly pastChats: PastChatsService,
  ) {}

  async gaps(user: AuthUser): Promise<OnboardingGapDto[]> {
    const member = await this.staff.get(user.id);
    return findOnboardingGaps({
      name: member.name,
      phone: member.phone,
      portfolioUrl: member.portfolioUrl,
      workWindowCount: member.workHours.length,
    });
  }

  async complete(user: AuthUser): Promise<void> {
    const [gap] = await this.gaps(user);
    if (gap)
      throw domainError(
        'onboarding_incomplete',
        `לא ניתן לסיים עדיין: ${gap.message}`,
      );
    await this.settings.update({ onboardingCompleted: true });
  }

  async setup(user: AuthUser): Promise<SetupDto> {
    const [settings, facts] = await Promise.all([
      this.settings.get(),
      this.facts(user),
    ]);
    return setupView(facts, parseChecklist(settings.setupChecklist));
  }

  async skip(user: AuthUser, id: SetupStepId): Promise<SetupDto> {
    if (stageOf(id) === 1) throw domainError('setup_step_required');
    await this.mutate((checklist) => dismissItem(checklist, id));
    return this.setup(user);
  }

  async hide(user: AuthUser): Promise<SetupDto> {
    if (!(await this.setup(user)).botReady)
      throw domainError('setup_not_ready');
    await this.mutate(dismissCard);
    return this.setup(user);
  }

  /** Calendar, portfolio and notifications are the asking member's own; the rest belong to the studio. */
  private async facts(user: AuthUser): Promise<SetupFacts> {
    const [settings, team, calendar, faq, closures, device, pastChats] = await Promise.all(
      [
        this.settings.get(),
        this.staff.list(),
        this.calendars.isConnected(user.id),
        this.faq.list(),
        this.closures.list(),
        this.devices.hasDevice(user.id),
        this.pastChats.exist(),
      ],
    );
    const active = team.filter((m) => m.active);
    const me = team.find((m) => m.id === user.id);
    return {
      whatsapp: this.whatsapp.isConfigured(),
      work_hours: active
        .filter((m) => !m.invitePending)
        .every((m) => m.workHours.length > 0),
      google_calendar: calendar,
      payment: filled(settings.paymentInstructions),
      faq: faq.length > 0,
      health_form: filled(settings.healthDeclarationFormUrl),
      policies: settings.touchUpPolicy !== null,
      closures: closures.length > 0,
      portfolio: filled(me?.portfolioUrl),
      past_chats: pastChats,
      team: active.length > 1,
      notifications: device,
      review_link: filled(settings.googleReviewLink),
    };
  }

  private async mutate(
    change: (checklist: Checklist) => Checklist,
  ): Promise<void> {
    await this.settings.changeSetupChecklist((stored) =>
      change(parseChecklist(stored)),
    );
  }
}
