import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Mailer, type MailContent } from '@nestjs/mail';
import type { Env } from '../config/env.schema.js';
import { MailLogoService } from './branding/mail-logo.service.js';
import type { MailContext } from './templates/layout.js';
import {
  loginCodeMail,
  type LoginCodeMailParams,
} from './templates/login-code.mail.js';
import {
  staffInviteMail,
  type StaffInviteMailParams,
} from './templates/staff-invite.mail.js';

/**
 * The only place that sends mail. It wraps `@nestjs/mail` (pre-1.0) so a change of library stays
 * local, and it never throws: a failed delivery is logged and reported as `false`, because the
 * flows that send mail (invite, login code) must not fail when SMTP is down. Every mail leaves with the logo
 * inline and with the host it is sent from named in the footer, so a template never deals with either.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    private readonly mailer: Mailer,
    private readonly logo: MailLogoService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  sendStaffInvite(to: string, params: StaffInviteMailParams): Promise<boolean> {
    return this.deliver('staff invite', to, (context) =>
      staffInviteMail(params, context),
    );
  }

  sendLoginCode(to: string, params: LoginCodeMailParams): Promise<boolean> {
    return this.deliver('login code', to, (context) =>
      loginCodeMail(params, context),
    );
  }

  private async deliver(
    kind: string,
    to: string,
    render: (context: MailContext) => MailContent,
  ): Promise<boolean> {
    try {
      const sourceHost = this.config.get('SMTP_HOST', { infer: true });
      const content = render({ sourceHost });
      await this.mailer.send({
        to,
        ...content,
        attachments: [
          ...(content.attachments ?? []),
          await this.logo.attachment(),
        ],
      });
      return true;
    } catch (error) {
      this.logger.warn(
        `Delivering ${kind} mail failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
