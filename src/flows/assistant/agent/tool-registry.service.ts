import { Injectable } from '@nestjs/common';
import type { Tool } from 'ai';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import type { AssistantToolContext, AssistantToolSet } from './tool.rules.js';
import { AnalyticsAssistantTools } from '../tools/analytics.tools.js';
import { CalendarAssistantTools } from '../tools/calendar/calendar.tools.js';
import { CalendarReadAssistantTools } from '../tools/calendar/calendar-read.tools.js';
import { ConversationReadAssistantTools } from '../tools/conversation-read.tools.js';
import { CustomersAssistantTools } from '../tools/customers.tools.js';
import { MessagingAssistantTools } from '../tools/messaging.tools.js';
import { PaymentsAssistantTools } from '../tools/payments.tools.js';
import { ProjectsAssistantTools } from '../tools/projects.tools.js';
import { StaffAssistantTools } from '../tools/staff.tools.js';
import { WaitlistAssistantTools } from '../tools/waitlist.tools.js';

/**
 * Every tool the assistant has, and the single chokepoint for approval: nothing else decides whether
 * a call needs approval, and nothing else reaches a tool set's `commit`.
 */
@Injectable()
export class AssistantToolRegistry {
  private readonly sets: AssistantToolSet[];

  constructor(
    calendarRead: CalendarReadAssistantTools,
    calendar: CalendarAssistantTools,
    projects: ProjectsAssistantTools,
    payments: PaymentsAssistantTools,
    conversations: ConversationReadAssistantTools,
    messaging: MessagingAssistantTools,
    customers: CustomersAssistantTools,
    analytics: AnalyticsAssistantTools,
    waitlist: WaitlistAssistantTools,
    staff: StaffAssistantTools,
  ) {
    this.sets = [
      calendarRead,
      calendar,
      projects,
      payments,
      conversations,
      messaging,
      customers,
      analytics,
      waitlist,
      staff,
    ];
  }

  /** The tools the model gets for one turn. */
  build(ctx: AssistantToolContext): Record<string, Tool> {
    return Object.assign({}, ...this.sets.map((set) => set.build(ctx)));
  }

  /** Every write tool name, including the ones that exist only as a commit. */
  get writeToolNames(): Set<string> {
    return new Set(this.sets.flatMap((set) => [...set.writeTools]));
  }

  requiresApproval(toolName: string): boolean {
    return this.writeToolNames.has(toolName);
  }

  commit(
    toolName: string,
    args: Record<string, unknown>,
    actor: AuthUser,
  ): Promise<string> {
    const owner = this.sets.find((set) => set.writeTools.has(toolName));
    if (!owner)
      throw new Error(`No commit handler registered for tool "${toolName}"`);
    return owner.commit(toolName, args, actor);
  }
}
