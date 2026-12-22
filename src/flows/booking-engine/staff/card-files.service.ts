import { Injectable } from '@nestjs/common';
import { bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { nameOfKey } from '../../../platform/storage/media-file.rules.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import type { BotCardDto } from './cards.dto.js';

/** A proof keeps the stable address of the message's file (`/v1/messages/<id>/media`); this is that message. */
const messageOf = (stored: string | null): string | undefined => stored?.match(/^\/v1\/messages\/([^/]+)\/media$/)?.[1];

/** The customer's files behind a decision card: the inspiration pictures of a request and the receipt of a deposit. */
@Injectable()
export class CardFiles {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
  ) {}

  /**
   * References are storage keys of the customer's files. A file that was still downloading when the bot
   * read the message is kept as `message:<id>` (or the bare id) and shows once it arrived (BC-071).
   */
  private async referenceKeys(refs: string[]): Promise<string[]> {
    const ids = refs.filter((r) => !r.startsWith('messages/')).map((r) => r.replace(/^message:/, ''));
    const late = ids.length
      ? await this.prisma.message.findMany({ where: { id: { in: ids } }, select: { id: true, mediaKey: true } })
      : [];
    const keys = refs.flatMap((r) => {
      if (r.startsWith('messages/')) return [r];
      const key = late.find((m) => m.id === r.replace(/^message:/, ''))?.mediaKey;
      return key ? [key] : [];
    });
    return [...new Set(keys)];
  }

  async links(refs: string[]): Promise<BotCardDto['referenceImages']> {
    return Promise.all(
      (await this.referenceKeys(refs)).map(async (key) => ({
        url: await this.storage.signedUrl(key),
        downloadUrl: await this.storage.signedUrl(key, undefined, nameOfKey(key)),
        name: nameOfKey(key),
      })),
    );
  }

  private async keyOfMessage(id: string): Promise<string | null> {
    const message = await this.prisma.message.findUnique({ where: { id }, select: { mediaKey: true } });
    return message?.mediaKey ?? null;
  }

  /** The app needs a link it can load. */
  async receiptLink(stored: string | null): Promise<string | null> {
    const id = messageOf(stored);
    if (!id) return stored;
    const key = await this.keyOfMessage(id);
    return key && this.storage.signedUrl(key);
  }

  /** The storage keys of a card's files, for a reader that looks at the files themselves. */
  async keysOf(kind: 'estimate' | 'approval' | 'proof', id: string): Promise<string[]> {
    if (kind === 'proof') {
      const deposit = await this.prisma.deposit.findUnique({
        where: { id },
        include: { proofs: { where: { status: 'pending_verification' }, orderBy: { createdAt: 'desc' }, select: { receiptUrl: true } } },
      });
      if (!deposit) throw domainError('bot_card_not_open');
      const ids = deposit.proofs.flatMap((p) => messageOf(p.receiptUrl) ?? []);
      const keys = await Promise.all(ids.map((messageId) => this.keyOfMessage(messageId)));
      return keys.filter((k) => k !== null);
    }
    const request = await this.prisma.bookingRequest.findUnique({ where: { id }, select: { details: true } });
    if (!request) throw domainError('bot_card_not_open');
    return this.referenceKeys(bookingRequestDetailsSchema.parse(request.details ?? {}).references);
  }
}
