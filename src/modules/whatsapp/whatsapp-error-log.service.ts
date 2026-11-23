import { Injectable, Logger } from '@nestjs/common';
import type { WhatsappErrorSource } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';

/** Recent failures of the WhatsApp integration, for the diagnostics screen. */
@Injectable()
export class WhatsAppErrorLog {
  private readonly logger = new Logger(WhatsAppErrorLog.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Best effort: a logging failure must never break the flow it is logging. */
  async log(source: WhatsappErrorSource, message: string): Promise<void> {
    try {
      await this.prisma.whatsappErrorLog.create({
        data: { source, message: message.slice(0, 2000) },
      });
    } catch (error) {
      this.logger.error('failed to persist an error log entry', error);
    }
  }

  recent(limit = 20) {
    return this.prisma.whatsappErrorLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}
