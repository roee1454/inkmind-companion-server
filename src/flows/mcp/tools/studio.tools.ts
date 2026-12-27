import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { FaqService } from '../../../domain/faq/faq.service.js';
import { CustomerBotSettingsService } from '../../../domain/settings/customer-bot/customer-bot.service.js';
import { PolicyService } from '../../../domain/settings/policy/policy.service.js';
import { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import { StudioSettingsService } from '../../../domain/settings/studio/studio-settings.service.js';
import { StaffService } from '../../../domain/staff/staff.service.js';
import { ANALYTICS_PERIODS } from '../../../domain/views/analytics/analytics.rules.js';
import { AnalyticsService } from '../../../domain/views/analytics/analytics.service.js';
import { isAdminRole } from '../../../platform/common/auth/auth-user.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';

/** The studio itself, read only: who works there and when, its settings and policies, what the bot knows. */
@Injectable()
export class StudioTools implements McpToolSet {
  constructor(
    private readonly staff: StaffService,
    private readonly studio: StudioSettingsService,
    private readonly policy: PolicyService,
    private readonly projectPolicy: ProjectPolicyService,
    private readonly customerBot: CustomerBotSettingsService,
    private readonly faq: FaqService,
    private readonly analytics: AnalyticsService,
  ) {}

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      { name: 'list_staff', description: 'Every staff member with role and weekly work hours (the hours bookable slots come from).', input: {}, effect: 'read' },
      () => this.staff.list(),
    );
    defineTool(
      server,
      actor,
      { name: 'get_staff_member', description: 'One staff member by id.', input: { id: z.string().min(1) }, effect: 'read' },
      ({ id }) => this.staff.get(id),
    );
    defineTool(
      server,
      actor,
      { name: 'get_studio_settings', description: 'The studio settings (name, timezone, policies).', input: {}, effect: 'read' },
      () => this.studio.get(),
    );
    defineTool(
      server,
      actor,
      { name: 'get_policies', description: 'The policies staff work by: deposits and cancellations, and how a project moves.', input: {}, effect: 'read' },
      async () => {
        const [policy, projects] = await Promise.all([this.policy.get(), this.projectPolicy.get()]);
        return { policy, projects };
      },
    );
    defineTool(
      server,
      actor,
      { name: 'get_bot_settings', description: 'How the customer bot works: its level, hours, texts and reminder times, and what the studio wrote about itself for the bot (`botContext`).', input: {}, effect: 'read' },
      () => this.customerBot.get(),
    );
    defineTool(
      server,
      actor,
      { name: 'list_faq', description: "The questions and answers the bot answers customers from. The studio's own words: use them when you answer too.", input: {}, effect: 'read' },
      () => this.faq.list(),
    );
    // The analytics are the owner's and the admins', in the app and here.
    if (!isAdminRole(actor.role)) return;
    defineTool(
      server,
      actor,
      {
        name: 'get_analytics',
        description:
          'Where new customers (inquiries) of the last 30, 90 or 365 days came from and how far they got: by source, how many asked to book, got an estimate, had a slot held and a confirmed appointment, where the rest stopped, and by artist and style. Test customers (+999) are left out unless includeSimulated is true. Small numbers are counts, not trends.',
        input: { period: z.enum(ANALYTICS_PERIODS).default('30d'), includeSimulated: z.boolean().default(false) },
        effect: 'read',
      },
      (query) => this.analytics.inquiries(query),
    );
    defineTool(
      server,
      actor,
      {
        name: 'get_source_links',
        description: 'A WhatsApp link per place the studio advertises (Instagram, TikTok, Google...). A customer who writes through one is counted under that source.',
        input: {},
        effect: 'read',
      },
      () => this.analytics.sourceLinks(),
    );
  }
}
