import { Injectable, Logger } from '@nestjs/common';
import type { MailAttachmentInput } from '@nestjs/mail';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ObjectStorage } from '../../storage/object-storage.js';
import { APP_LOGO_PNG_BASE64 } from './app-logo.js';

/** What the templates reference as `<img src="cid:logo">`. */
export const MAIL_LOGO_CID = 'logo';

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/**
 * The logo every mail carries, as an inline part: the studio's own when it uploaded one, the app's otherwise.
 * It travels with the message instead of being linked because the stored logo is private (its links expire) and
 * mail clients block remote images by default. It never throws: a storage failure falls back to the app logo.
 */
@Injectable()
export class MailLogoService {
  private readonly logger = new Logger(MailLogoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
  ) {}

  async attachment(): Promise<MailAttachmentInput> {
    return (await this.studioLogo()) ?? appLogo();
  }

  private async studioLogo(): Promise<MailAttachmentInput | null> {
    try {
      const row = await this.prisma.settings.findFirst({
        select: { logoKey: true },
      });
      if (!row?.logoKey) return null;
      const object = await this.storage.get(row.logoKey);
      const extension = object && EXTENSIONS[object.contentType];
      if (!object || !extension) return null;
      return {
        filename: `logo.${extension}`,
        content: object.body,
        contentType: object.contentType,
        cid: MAIL_LOGO_CID,
      };
    } catch (error) {
      this.logger.warn(
        `Reading the studio logo failed, sending the app logo: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }
}

function appLogo(): MailAttachmentInput {
  return {
    filename: 'logo.png',
    content: Buffer.from(APP_LOGO_PNG_BASE64, 'base64'),
    contentType: 'image/png',
    cid: MAIL_LOGO_CID,
  };
}
