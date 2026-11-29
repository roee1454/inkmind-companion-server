import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogMailTransport, MailModule, SmtpTransport } from '@nestjs/mail';
import type { Env } from '../config/env.schema.js';
import { MailLogoService } from './branding/mail-logo.service.js';
import { FileOutboxClient } from './file-outbox.client.js';
import { MailService } from './mail.service.js';
import { MAIL_BRAND_NAME } from './templates/layout.js';

/**
 * The sender name is always `INKMIND`, so it is not configurable. SMTP when `SMTP_*` is configured (required in production); otherwise mail is written to the log (links included),
 * and also to `MAIL_OUTBOX_DIR` when set, which is what development and the dev-flow runner want. Port 465 uses implicit TLS, anything else upgrades with STARTTLS.
 */
@Global()
@Module({
  imports: [
    MailModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const host = config.get('SMTP_HOST', { infer: true });
        const user = config.get('SMTP_USERNAME', { infer: true });
        const pass = config.get('SMTP_PASSWORD', { infer: true });
        const address = config.get('SMTP_FROM_ADDRESS', { infer: true });
        const from = address ? { name: MAIL_BRAND_NAME, address } : undefined;
        if (!host || !user || !pass || !address) {
          const outbox = config.get('MAIL_OUTBOX_DIR', { infer: true });
          return {
            transport: outbox
              ? new FileOutboxClient(outbox)
              : new LogMailTransport(),
            from: from ?? {
              name: MAIL_BRAND_NAME,
              address: 'no-reply@localhost',
            },
          };
        }
        const port = config.get('SMTP_PORT', { infer: true });
        return {
          transport: new SmtpTransport({
            host,
            port,
            secure: port === 465,
            startTls: port === 465 ? 'never' : 'required',
            auth: { user, pass },
          }),
          from,
        };
      },
    }),
  ],
  providers: [MailService, MailLogoService],
  exports: [MailService],
})
export class AppMailModule {}
