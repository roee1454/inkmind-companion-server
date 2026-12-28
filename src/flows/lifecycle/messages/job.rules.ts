import type { BotLanguage } from '../../../generated/prisma/enums.js';
import type { TemplateComponent } from '../../../integrations/whatsapp/whatsapp.client.js';
import type { ProjectLifecycleTrigger } from '../../../domain/projects/lifecycle-trigger.rules.js';

/**
 * What the worker does once the message went out: the bookkeeping that stops it going out twice. A
 * job that fails every retry leaves it untouched, so the next tick's own time window can pick it up.
 */
export type LifecycleOnSuccess = { kind: 'project_trigger'; projectId: string; trigger: ProjectLifecycleTrigger };

export interface LifecycleMessageJob {
  customerId: string;
  messageBody: string;
  triggerName: string;
  templateName?: string;
  templateComponents?: TemplateComponent[];
  /** The template's language. A job queued before BC-201 has none and is Hebrew. */
  language?: BotLanguage;
  onSuccess: LifecycleOnSuccess;
}

/** One job per (trigger, target), so two ticks that overlap never send twice. */
export function lifecycleJobId(job: LifecycleMessageJob): string {
  return `lifecycle-${job.triggerName}-${job.onSuccess.projectId}`;
}
