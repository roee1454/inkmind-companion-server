import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LogMailTransport } from '@nestjs/mail';
import type { MailMessage } from '@nestjs/mail';

/**
 * Development and tests only (`MAIL_OUTBOX_DIR`, refused in production): logs each mail like the log
 * transport and also writes it as a JSON file, so a runner can read the sign-in code out of it.
 */
export class FileOutboxClient extends LogMailTransport {
  constructor(private readonly dir: string) {
    super();
  }

  override async send(message: MailMessage) {
    const result = await super.send(message);
    await mkdir(this.dir, { recursive: true });
    const name = `${Date.now()}-${randomUUID()}.json`;
    await writeFile(
      join(this.dir, name),
      JSON.stringify({
        to: message.envelope.to,
        subject: message.subject,
        text: message.text,
      }),
    );
    return result;
  }
}
