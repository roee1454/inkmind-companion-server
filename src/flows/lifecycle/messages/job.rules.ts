import type { TemplateComponent } from '../../../integrations/whatsapp/whatsapp.client.js';
import type {
  LifecycleTrigger,
  ProjectLifecycleTrigger,
} from '../../../domain/projects/lifecycle-trigger.rules.js';

/**
 * What the worker does once the message went out: the bookkeeping that stops it going out twice. A
 * job that fails every retry leaves it untouched, so the next tick's own time window can pick it up.
 */
export type LifecycleOnSuccess =
  | {
      kind: 'appointment_trigger';
      appointmentId: string;
      trigger: LifecycleTrigger;
    }
  | { kind: 'stalled_nudge'; conversationId: string }
  /** `awaitScore`: the message asked for a 1–10 score, so the conversation waits for the answer. */
  | {
      kind: 'project_trigger';
      projectId: string;
      trigger: ProjectLifecycleTrigger;
      awaitScore?: boolean;
    };

export interface LifecycleMessageJob {
  customerId: string;
  messageBody: string;
  triggerName: string;
  templateName?: string;
  templateComponents?: TemplateComponent[];
  onSuccess: LifecycleOnSuccess;
}

/** One job per (trigger, target), so two ticks that overlap never send twice. */
export function lifecycleJobId(job: LifecycleMessageJob): string {
  const s = job.onSuccess;
  const target =
    s.kind === 'appointment_trigger'
      ? s.appointmentId
      : s.kind === 'project_trigger'
        ? s.projectId
        : s.conversationId;
  return `lifecycle-${job.triggerName}-${target}`;
}
