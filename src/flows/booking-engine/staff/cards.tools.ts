import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { pictures } from '../../../platform/mcp/tool-pictures.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { CardFiles } from './card-files.service.js';
import { type CardAction, cardActionSchema, type CardKind, REJECTION_REASONS } from './cards.rules.js';
import { BotCardsService } from './cards.service.js';

const card = (kind: CardKind) => z.string().min(1).describe(`The entityId of the \`${kind}\` card (list_decision_cards).`);
const money = z.number().int().min(0).max(1_000_000).describe('Whole shekels.');

/** The terms of a tattoo, as an assistant gives them on a card or for a project (BC-193). */
export const estimateInput = {
  priceMin: money,
  priceMax: money.describe('Whole shekels, not below priceMin.'),
  durationMinutes: z.number().int().min(15).max(1440).describe('Length of one session of this piece.'),
  deposit: money.describe('The deposit of this piece, not above priceMax and taken off its final price. 0 means no deposit; ask the artist when you do not know it.'),
  sessions: z.number().int().min(1).max(50).default(1).describe('How many sessions the piece needs; the bot books the first.'),
};

/**
 * What staff decide on the cards of the app ("החלטות"), one tool per decision: price a tattoo or send it to a
 * consultation, approve a time or offer another, check a receipt or a health form, settle a deposit. Each runs the
 * same machines as the app, and the bot tells the customer.
 */
@Injectable()
export class DecisionCardTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly cards: BotCardsService,
    private readonly files: CardFiles,
    private readonly storage: ObjectStorage,
    private readonly registry: McpToolRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.add(this);
  }

  register(server: McpServer, actor: McpActor): void {
    const decide = async (kind: CardKind, id: string, action: CardAction) => {
      const customerId = await this.cards.act(kind, id, cardActionSchema.parse(action), actor);
      return { done: true, ...(await this.cards.recent(customerId)) };
    };

    defineTool(
      server,
      actor,
      {
        name: 'list_decision_cards',
        description:
          'What waits for a staff decision, oldest first. `estimate`: a tattoo to price (give_estimate, send_to_consultation, decline_request). `approval`: a time to approve (approve_booking, propose_booking_time, reject_booking_time). `proof`: a deposit receipt (decide_deposit_proof). `health_form`: a declaration with an answer that needs a look (decide_health_form). `settlement`: the deposit of an appointment that did not take place (settle_deposit). `arrival`: half an hour into an appointment, whether the customer came (mark_arrival). `details` hold what the customer described; look at their pictures with view_card_pictures.',
        input: {},
        effect: 'read',
      },
      () => this.cards.list(),
    );
    defineTool(
      server,
      actor,
      {
        name: 'view_card_pictures',
        description: "The inspiration pictures of an `estimate` or `approval` card, or the receipt of a `proof` card, as images. Look at them before pricing a tattoo or verifying a payment.",
        input: { kind: z.enum(['estimate', 'approval', 'proof']), entityId: z.string().min(1) },
        effect: 'read',
      },
      async ({ kind, entityId }) => pictures(this.storage, await this.files.keysOf(kind, entityId)),
    );
    defineTool(
      server,
      actor,
      {
        name: 'give_estimate',
        description:
          'Give the price range, length and deposit of a tattoo, as the artist does on an `estimate` card: every job has its own, there is no studio default. The customer is told them at once and the bot goes on to find a time. A request with no artist chosen becomes yours. When size, placement or style are too vague to price, use send_to_consultation instead of guessing.',
        input: { requestId: card('estimate'), ...estimateInput },
        effect: 'customer',
      },
      ({ requestId, ...estimate }) => decide('estimate', requestId, { action: 'estimate', estimate }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'send_to_consultation',
        description: 'Answer an `estimate` card with "this needs a consultation first" instead of a price. The bot offers the customer a consultation and finds a time for it.',
        input: { requestId: card('estimate') },
        effect: 'customer',
      },
      ({ requestId }) => decide('estimate', requestId, { action: 'needs_consultation' }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'decline_request',
        description: 'Turn down the tattoo of an `estimate` card. The bot tells the customer and offers another artist; the one who declined is not offered again for it.',
        input: { requestId: card('estimate') },
        effect: 'customer',
      },
      ({ requestId }) => decide('estimate', requestId, { action: 'decline' }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'approve_booking',
        description:
          'Approve the time of an `approval` card. The appointment is created and held, and the bot sends the customer what is still missing (health form, deposit). Check the calendar first (find_free_slots with this requestId, or list_appointments).',
        input: { requestId: card('approval') },
        effect: 'customer',
      },
      ({ requestId }) => decide('approval', requestId, { action: 'approve' }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'propose_booking_time',
        description: 'Answer an `approval` card with another time. The bot offers it to the customer, who still has to say yes.',
        input: { requestId: card('approval'), start: z.iso.datetime().describe('UTC instant, e.g. 2027-01-05T09:00:00Z.') },
        effect: 'customer',
      },
      ({ requestId, start }) => decide('approval', requestId, { action: 'propose_slot', start }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'reject_booking_time',
        description: `Refuse the time of an \`approval\` card; the bot asks the customer for another. A fixed reason is sent as: ${Object.entries(REJECTION_REASONS)
          .map(([k, v]) => `${k} = "${v}"`)
          .join(', ')}. \`other\` sends your own text as written, in the customer's language.`,
        input: {
          requestId: card('approval'),
          reason: z.enum(['artist_unavailable', 'slot_reserved', 'needs_more_time', 'other']),
          text: z.string().trim().min(1).max(1000).optional().describe('Required with `other`.'),
        },
        effect: 'customer',
      },
      ({ requestId, reason, text }) => decide('approval', requestId, { action: 'reject', reason, ...(text ? { text } : {}) }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'decide_deposit_proof',
        description:
          'Decide a `proof` card after looking at the receipt (view_card_pictures): `verify` records the deposit as paid, `reject` says the payment was not received and asks again, `unrelated` says the file is no receipt. Verify only when the amount and the date on the receipt fit the card.',
        input: { depositId: card('proof'), decision: z.enum(['verify', 'reject', 'unrelated']) },
        effect: 'customer',
      },
      ({ depositId, decision }) => decide('proof', depositId, decision === 'reject' ? { action: 'reject', reason: 'other' } : { action: decision }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'decide_health_form',
        description:
          "Decide a `health_form` card: read its healthAnswers first. `will_talk` hands the conversation to a person of the studio, and is the right choice whenever an answer marked `alert` could matter to the customer's health. `approve` clears them for the tattoo; `reject` cancels the appointment, tells the customer, and hands the conversation to a person.",
        input: { formId: card('health_form'), decision: z.enum(['approve', 'reject', 'will_talk']) },
        effect: 'customer',
      },
      ({ formId, decision }) => decide('health_form', formId, decision === 'reject' ? { action: 'reject', reason: 'other' } : { action: decision }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'settle_deposit',
        description:
          'Decide what happens to the deposit of an appointment that did not take place (`settlement` card): `refund` it, keep it (`forfeit`), or keep it as `credit` for the next appointment. This records the decision; it moves no money and says nothing to the customer.',
        input: { depositId: card('settlement'), decision: z.enum(['refund', 'forfeit', 'credit']) },
        effect: 'write',
      },
      ({ depositId, decision }) => decide('settlement', depositId, { action: decision }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'mark_arrival',
        description:
          'Answer an `arrival` card: whether the customer came to the appointment that began half an hour ago. `no_show` marks the appointment and the bot offers the customer a new time at once; ask the artist when you do not know.',
        input: { appointmentId: card('arrival'), answer: z.enum(['arrived', 'no_show']) },
        effect: 'customer',
      },
      ({ appointmentId, answer }) => decide('arrival', appointmentId, { action: answer }),
    );
  }
}
