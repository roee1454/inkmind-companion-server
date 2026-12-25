import { Injectable } from '@nestjs/common';
import type { BotQuestion } from '../../../../domain/conversations/bot-question/bot-question.rules.js';
import { PrismaService } from '../../../../platform/prisma/prisma.service.js';
import { ObjectStorage } from '../../../../platform/storage/object-storage.js';
import { type ArtistCard, FEWEST_CARDS, largePicture, MOST_CARDS } from './rich.rules.js';

/** The cards are not sent again within a day: the customer still has them above. */
const AGAIN_AFTER_MS = 86_400_000;
/** WhatsApp takes these as the picture of a card (not WebP). */
const CARD_PICTURE = /\.(?:jpe?g|png)$/iu;

/** BC-179: the artists of a "who would you like?" question as cards, when every one of them has a picture and a portfolio. */
@Injectable()
export class ArtistCards {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
  ) {}

  async of(question: BotQuestion | null, conversationId: string | null): Promise<ArtistCard[] | null> {
    if (question?.kind !== 'choose_artist' || !conversationId) return null;
    const ids = question.options.map((o) => o.value).filter((v) => v !== 'any');
    if (ids.length < FEWEST_CARDS || ids.length > MOST_CARDS) return null;
    const [staff, sent] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, portfolioUrl: true, avatarKey: true, googleCredential: { select: { googleAccountPicture: true } } } }),
      this.prisma.message.count({ where: { conversationId, type: 'interactive', direction: 'outbound', createdAt: { gte: new Date(Date.now() - AGAIN_AFTER_MS) } } }),
    ]);
    if (sent) return null;
    const cards: ArtistCard[] = [];
    for (const id of ids) {
      const artist = staff.find((s) => s.id === id);
      // The uploaded picture first: Google's is a small portrait.
      const google = artist?.googleCredential?.googleAccountPicture;
      const picture = artist?.avatarKey && CARD_PICTURE.test(artist.avatarKey) ? await this.storage.signedUrl(artist.avatarKey) : google ? largePicture(google) : null;
      if (!artist?.portfolioUrl || !picture) return null;
      cards.push({ name: artist.name, picture, portfolio: artist.portfolioUrl });
    }
    return cards;
  }
}
