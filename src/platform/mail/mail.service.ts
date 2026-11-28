import { Injectable, Logger } from '@nestjs/common';
import { Mailer } from '@nestjs/mail';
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
 * flows that send mail (invite, login code) must not fail when SMTP is down.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly mailer: Mailer) {}

  sendStaffInvite(to: string, params: StaffInviteMailParams): Promise<boolean> {
    return this.deliver('staff invite', () =>
      this.mailer.send({ to, ...staffInviteMail(params) }),
    );
  }

  sendLoginCode(to: string, params: LoginCodeMailParams): Promise<boolean> {
    return this.deliver('login code', () =>
      this.mailer.send({ to, ...loginCodeMail(params) }),
    );
  }

  private async deliver(
    kind: string,
    send: () => Promise<unknown>,
  ): Promise<boolean> {
    try {
      await send();
      return true;
    } catch (error) {
      this.logger.warn(
        `Delivering ${kind} mail failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
