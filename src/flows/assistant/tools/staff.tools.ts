import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { parseWorkHours } from '../../../domain/staff/staff.rules.js';
import { AssistantCalendarReads } from '../assistant-calendar-reads.service.js';
import { fuzzySearchByName, readTool } from '../assistant-tool.tools.js';
import type { AssistantToolSet } from '../assistant-tool.rules.js';

const ROLE_LABELS: Record<string, string> = {
  owner: 'בעלים',
  admin: 'מנהל/ת',
  staff: 'איש/אשת צוות',
};

/**
 * The anti-hallucination gate for `staffId` (mirrors `suggest_artists` in the customer-facing bot):
 * the owner knows staff by name, never by id, so any tool that takes a `staffId` must have its id
 * resolved through this tool first, never asked of the owner or guessed by the model.
 */
@Injectable()
export class StaffAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set();

  constructor(private readonly calendar: AssistantCalendarReads) {}

  build() {
    return {
      list_staff: readTool(
        'מחזיר את רשימת אנשי/נשות הצוות (מזהה, שם, תפקיד), ממוינת לפי התאמה לשם המבוקש — ההתאמה הקרובה ביותר קודם. סובלני לטעויות הקלדה ולשם חלקי, אין צורך לוודא איות מדויק מול הבעלים. יש להשתמש בכלי זה כדי לאתר את staffId הנכון לפי שם — לעולם אין לבקש מהבעלים "מזהה" של איש/אשת צוות, ואין לנחש מזהה.',
        z.object({
          query: z
            .string()
            .optional()
            .describe('חיפוש חופשי בשם — השאירו ריק כדי לקבל את כל הצוות'),
        }),
        async ({ query }) => {
          const records = await this.calendar.allStaff();
          const filtered = fuzzySearchByName(
            records,
            query || '',
            (r) => r.name || '',
          );
          return {
            status: 'success',
            message: `נמצאו ${filtered.length} אנשי/נשות צוות.`,
            data: filtered.map((r) => ({
              staffId: r.id,
              name: r.name,
              phone: r.phone || null,
              role: r.role,
              roleLabel: ROLE_LABELS[r.role] || r.role,
              portfolioUrl: r.portfolioUrl || null,
              bio: r.bio || null,
              workHours: parseWorkHours(r.workHours),
              active: r.active,
            })),
          };
        },
      ),
    };
  }

  commit(toolName: string): Promise<string> {
    return Promise.reject(new Error(`Unknown staff action: ${toolName}`));
  }
}
