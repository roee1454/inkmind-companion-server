import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogMailTransport, MailModule, SmtpTransport } from '@nestjs/mail';
import type { Env } from '../config/env.schema.js';
import { MailService } from './mail.service.js';

/**
 * SMTP when `SMTP_*` is configured; otherwise mail is written to the log (links included), which
 * is what development and tests want. Port 465 uses implicit TLS, anything else upgrades with STARTTLS.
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
        const from = address
          ? { name: config.get('SMTP_FROM_NAME', { infer: true }), address }
          : undefined;
        if (!host || !user || !pass || !address) {
          return {
            transport: new LogMailTransport(),
            from: from ?? 'Inkmind CRM <no-reply@localhost>',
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
  providers: [MailService],
  exports: [MailService],
})
export class AppMailModule {}
