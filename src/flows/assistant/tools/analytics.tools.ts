import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AssistantMoneyReads } from '../assistant-money-reads.service.js';
import { readTool } from '../assistant-tool.tools.js';
import type { AssistantToolSet } from '../assistant-tool.rules.js';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

@Injectable()
export class AnalyticsAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set();

  constructor(private readonly money: AssistantMoneyReads) {}

  build() {
    return {
      get_business_summary: readTool(
        'מציג סיכום עסקי לטווח תאריכים: הכנסות בפועל מול לחיוב, מספר תורים לפי סטטוס, ואחוז אי-הגעות.',
        z.object({ fromDate: ymd, toDate: ymd }),
        async ({ fromDate, toDate }) => ({
          status: 'success',
          message: `סיכום עסקי מ-${fromDate} עד ${toDate}.`,
          data: await this.money.businessSummary(fromDate, toDate),
        }),
      ),
    };
  }

  commit(toolName: string): Promise<string> {
    return Promise.reject(new Error(`Unknown analytics action: ${toolName}`));
  }
}
