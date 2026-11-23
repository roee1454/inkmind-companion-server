import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { toYmd } from '../../../platform/common/time/date-utils.js';
import { minutesToTimeString } from '../../../platform/common/time/time-intervals.js';
import { LostReason, ProjectStage } from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { PipelineService } from '../../../domain/projects/pipeline.service.js';
import { PROJECT_STAGE_LABELS } from '../../../domain/projects/project-labels.rules.js';
import { ProjectReadService } from '../../../domain/projects/project-read.service.js';
import { ProjectsService } from '../../../domain/projects/projects.service.js';
import {
  readTool,
  writeTool,
  type AssistantToolContext,
  type AssistantToolSet,
} from '../assistant-tool.js';
import { KIND_LABELS, LOST_REASON_LABELS } from '../assistant-labels.js';
import type { McpActionDiff } from '../assistant.types.js';

/** A typed phone number matches however it is written: "050-111", "+972 50 111", "0501110002". */
export function phoneMatches(phone: string, query: string): boolean {
  const wanted = query.replace(/\D/g, '').replace(/^(972|0+)/, '');
  return wanted.length >= 3 && phone.replace(/\D/g, '').includes(wanted);
}

const stageLabel = (stage: string) =>
  PROJECT_STAGE_LABELS[stage as ProjectStage] || stage;

@Injectable()
export class ProjectsAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set(['update_project_stage']);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pipeline: PipelineService,
    private readonly reads: ProjectReadService,
    private readonly projects: ProjectsService,
  ) {}

  build(ctx: AssistantToolContext) {
    return {
      search_projects: readTool(
        'מחפש פרויקטים של לקוחות לפי שם לקוח, טלפון, שם פרויקט או שלב במשפך (inquiry, consultation_scheduled, consultation_done, quoted, booked, in_progress, completed, lost).',
        z.object({
          query: z
            .string()
            .optional()
            .describe('חיפוש חופשי בשם הלקוח/ה, טלפון או כותרת הפרויקט'),
          stage: z
            .enum(ProjectStage)
            .optional()
            .describe('סינון לפי שלב הפרויקט'),
          staffId: z
            .string()
            .optional()
            .describe('סינון לפי מזהה איש/אשת צוות משויך'),
        }),
        async ({ query, stage, staffId }) => {
          let { projects } = await this.pipeline.load(ctx.actor);
          if (stage) projects = projects.filter((p) => p.stage === stage);
          if (staffId) projects = projects.filter((p) => p.staffId === staffId);
          const q = (query || '').trim().toLowerCase();
          if (q)
            projects = projects.filter(
              (p) =>
                (p.customerName || '').toLowerCase().includes(q) ||
                (p.customerPhone || '').includes(q) ||
                phoneMatches(p.customerPhone || '', q) ||
                (p.title || '').toLowerCase().includes(q),
            );
          const data = projects.map((p) => ({
            projectId: p.projectId,
            title: p.title,
            customerId: p.customerId,
            customerName: p.customerName || 'ללא שם',
            customerPhone: p.customerPhone,
            stage: p.stage,
            stageLabel: stageLabel(p.stage),
            artistName: p.staffName || 'לא משויך',
            progress: p.estimatedSessions
              ? `סשן ${p.sessionsDone} מתוך ~${p.estimatedSessions}`
              : p.sessionsDone > 0
                ? `בוצעו ${p.sessionsDone} סשנים`
                : 'טרם החלו סשנים',
            quote:
              p.quoteMin && p.quoteMax ? `₪${p.quoteMin}–₪${p.quoteMax}` : null,
            balanceDueIls: p.due,
            creditIls: p.credit,
            nextAppointmentAt: p.nextAppointmentAt,
            lostReason: p.lostReason
              ? LOST_REASON_LABELS[p.lostReason] || p.lostReason
              : null,
            lostNote: p.lostNote,
          }));
          return {
            status: 'success',
            message: `נמצאו ${data.length} פרויקטים.`,
            data: data.slice(0, 30),
          };
        },
      ),

      get_project: readTool(
        'מחזיר את הפרטים המלאים של פרויקט: שלב, הצעת מחיר, יתרות לתשלום, והיסטוריית ציר הזמן של התורים (סשנים/ייעוצים).',
        z.object({ projectId: z.string().describe('מזהה הפרויקט') }),
        async ({ projectId }) => {
          const details = await this.reads.details(projectId, ctx.actor);
          return {
            status: 'success',
            message: `פרטי פרויקט: ${details.title}.`,
            data: {
              id: details.id,
              title: details.title,
              stage: details.stage,
              stageLabel: stageLabel(details.stage),
              customer: details.customer,
              quoteMin: details.quoteMin,
              quoteMax: details.quoteMax,
              estimatedSessions: details.estimatedSessions,
              lostReason: details.lostReason
                ? LOST_REASON_LABELS[details.lostReason] || details.lostReason
                : null,
              lostNote: details.lostNote,
              timeline: details.timeline.map((t) => {
                const start = new Date(t.startTime);
                return {
                  id: t.id,
                  kind: t.kind,
                  kindLabel: KIND_LABELS[t.kind] ?? t.kind,
                  status: t.status,
                  date: toYmd(start),
                  timeSlot: minutesToTimeString(
                    start.getHours() * 60 + start.getMinutes(),
                  ),
                  sessionNumber: t.projectPosition?.sessionNumber ?? null,
                };
              }),
            },
          };
        },
      ),

      update_project_stage: writeTool(
        ctx,
        'update_project_stage',
        'מציע לעדכן שלב פרויקט יזום: סימון כאבוד (mark_lost) עם סיבה, פתיחה מחדש (reopen), או סיום ידני (complete_manually). לעולם לא משנה מיד — רק מציג הצעה לאישור.',
        z.object({
          projectId: z.string().describe('מזהה הפרויקט לעדכון'),
          action: z
            .enum(['mark_lost', 'reopen', 'complete_manually'])
            .describe('הפעולה המבוקשת'),
          reason: z
            .enum(LostReason)
            .optional()
            .describe('סיבת האובדן (חובה אם הפעולה היא mark_lost)'),
          note: z.string().optional().describe('הערה חופשית נוספת'),
        }),
        async ({ projectId, action, reason, note }) => {
          const project = await this.prisma.project.findUniqueOrThrow({
            where: { id: projectId },
            include: { customer: true },
          });
          if (action === 'mark_lost' && !reason)
            throw new Error(
              'יש לציין סיבת אובדן (reason) כאשר מסמנים פרויקט כאבוד.',
            );
          const actionDesc =
            action === 'mark_lost'
              ? `סימון כאבוד (${reason ? LOST_REASON_LABELS[reason] || reason : ''})`
              : action === 'reopen'
                ? 'פתיחה מחדש'
                : 'סיום ידני';
          const rows = [
            {
              label: 'פעולה',
              before: stageLabel(project.stage),
              after: actionDesc,
            },
          ];
          if (note) rows.push({ label: 'הערה', before: '—', after: note });
          return {
            summary: `עדכון שלב פרויקט — ${project.title || 'פרויקט'} (${project.customer.name || 'לקוח ללא שם'})`,
            rows,
          } satisfies McpActionDiff;
        },
      ),
    };
  }

  async commit(
    toolName: string,
    args: Record<string, unknown>,
    actor: AuthUser,
  ): Promise<string> {
    if (toolName !== 'update_project_stage')
      throw new Error(`Unknown projects action: ${toolName}`);
    const { projectId, action, reason, note } = args as {
      projectId: string;
      action: 'mark_lost' | 'reopen' | 'complete_manually';
      reason?: LostReason;
      note?: string;
    };
    if (action === 'mark_lost') {
      if (!reason) throw new Error('סיבת אובדן חסרה.');
      await this.projects.markLost(projectId, { reason, note }, actor);
      return 'הפרויקט סומן כאבוד בהצלחה.';
    }
    if (action === 'reopen') {
      await this.projects.reopen(projectId, actor);
      return 'הפרויקט נפתח מחדש בהצלחה.';
    }
    if (action === 'complete_manually') {
      await this.projects.complete(projectId, actor);
      return 'הפרויקט סומן כהושלם בהצלחה.';
    }
    throw new Error(`Invalid action: ${action}`);
  }
}
