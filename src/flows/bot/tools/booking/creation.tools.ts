import { z } from 'zod';
import { sanitizePromptText } from '../../../../platform/common/text/sanitization.js';
import { DETERMINISTIC_TEMPLATES } from '../../../../domain/whatsapp/customer-text.rules.js';
import {
  followUpStaffNote,
  holdDescription,
  holdDurationHours,
  holdKind,
  resolveBookingType,
  type BookingScope,
  type TouchUpTerms,
} from './booking-scope.rules.js';
import {
  BIG_PIECE_LABELS,
  detectBigPiece,
} from '../../rails/big-piece.rules.js';
import { resolveArtistId } from '../../prompts/artist-roster.rules.js';
import { canTransition } from '../../../../domain/conversations/state/state.rules.js';
import { conversationLink } from '../../../../domain/notifications/notifications.rules.js';
import {
  sendDeterministicMessage,
  type ToolFactoryContext,
} from '../bot-tool.tools.js';

/** One more person's session in a booking made for two or three people together. */
const ADDITIONAL_SESSION = z.object({
  personName: z
    .string()
    .min(1)
    .describe('שם האדם הנוסף, כפי שהלקוח אמר (למשל שם החבר/ה)'),
  type: z.enum(['tattoo', 'sketch']).optional(),
  designDescription: z.string().default('ייקבע בפגישה'),
  placementSpot: z.string().default('טרם נקבע'),
  staffId: z.string().describe('מזהה האמן של האדם הנוסף (staffId)'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timeSlot: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationHours: z.number().min(0.5).max(24).default(2),
});

export function buildBookingCreationTools(ctx: ToolFactoryContext) {
  const {
    conversationId,
    customerId,
    transitionState,
    notifyStaff,
    botTool,
    services,
  } = ctx;
  const { conversations, studio, holds } = services;

  return {
    collect_tattoo_info: botTool(
      'יוצר החזקה זמנית (pending) על משבצת זמן לאחר שהלקוח סיפק תיאור קעקוע, מיקום על הגוף, אמן/ית, תאריך ושעה, ואישר את הסיכום. בפגישת סקיצה (sketch) — מיקום ועיצוב מוגמר אינם חובה (ניתן להעביר "טרם נקבע" / "ייקבע בפגישה"). הכלי מוודא שוב את זמינות המשבצת בעצמו — אין להניח שהיא פנויה גם אם check_availability הוחזר "success" קודם בשיחה.',
      z.object({
        type: z
          .enum(['tattoo', 'sketch'])
          .optional()
          .describe(
            'סוג התור: tattoo לקעקוע רגיל, או sketch לפגישת סקיצה/ייעוץ',
          ),
        designDescription: z
          .string()
          .default('ייקבע בפגישה')
          .describe(
            'תיאור קצר של רעיון הקעקוע. בפגישת סקיצה — ניתן להעביר רעיון כללי או "ייקבע בפגישה"',
          ),
        placementSpot: z
          .string()
          .default('טרם נקבע')
          .describe(
            'מיקום מיועד בגוף של הלקוח. בפגישת סקיצה — אם הלקוח לא סגור על מיקום, יש להעביר "טרם נקבע"',
          ),
        staffId: z
          .string()
          .describe('מזהה האמן שנבחר על ידי הלקוח לביצוע הקעקוע (staffId)'),
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך חייב להיות בפורמט YYYY-MM-DD')
          .describe('תאריך שנבחר לתור בפורמט YYYY-MM-DD'),
        timeSlot: z
          .string()
          .regex(
            /^([01]\d|2[0-3]):[0-5]\d$/,
            'שעה חייבת להיות בפורמט HH:MM בטווח 24 שעות',
          )
          .describe('שעת תחילת התור בפורמט HH:MM'),
        durationHours: z
          .number()
          .min(0.5)
          .max(24)
          .default(2)
          .describe(
            'משך התור המוערך בשעות (למשל: 0.5 לפגישת סקיצה של עד שעה, או 2-3.5 לקעקוע)',
          ),
        customerDeclinedPhotos: z
          .boolean()
          .default(false)
          .describe(
            'true רק אם נשאל במפורש ואין לו/מסרב לשלוח תמונת השראה או תמונת מיקום',
          ),
        allowException: z
          .boolean()
          .default(false)
          .describe(
            'יש להגדיר true אך ורק אם איש צוות/אמן הציע או אישר במפורש בהיסטוריית השיחה את השעה הזו, כדי לעקוף אילוצי מערכת.',
          ),
        additionalSessions: z
          .array(ADDITIONAL_SESSION)
          .max(3)
          .optional()
          .describe(
            'כשהלקוח קובע גם לאדם נוסף (חבר/ה שמגיע/ה איתו): תור נפרד לכל אדם נוסף, באותה קריאה. התור הראשון הוא של הלקוח עצמו. אל תקרא לכלי פעמיים.',
          ),
      }),
      async ({
        type,
        designDescription,
        placementSpot,
        staffId: requestedStaffId,
        date,
        timeSlot,
        durationHours = 2,
        customerDeclinedPhotos,
        allowException,
        additionalSessions,
      }) => {
        // A name where the id belongs (the id is easy to lose between turns) still reaches the right artist.
        const staffId =
          resolveArtistId(await studio.activeArtists(), requestedStaffId) ??
          requestedStaffId;
        const conversation = await conversations.conversation(conversationId);
        const info = (conversation.tattooInfo ?? undefined) as
          Record<string, unknown> | undefined;
        const finalType = resolveBookingType(type, info?.appointmentType);
        const effectiveDuration = holdDurationHours(finalType, durationHours);
        const cleanDesignDescription = sanitizePromptText(
          designDescription ||
            (finalType === 'sketch' ? 'פגישת סקיצה וייעוץ' : 'קעקוע כללי'),
          300,
        );
        const cleanPlacementSpot = sanitizePromptText(
          placementSpot || 'טרם נקבע',
          100,
        );
        // Set by start_booking: the next session or a touch-up of a piece the studio already has.
        const bookingScope = info?.bookingScope as BookingScope | undefined;
        const touchUpTermsChosen = info?.touchUpTerms as
          TouchUpTerms | undefined;
        const isFollowUp =
          bookingScope === 'next_session' || bookingScope === 'touch_up';

        // A regular session for a cover-up, a back, a sleeve or past 20 cm is never booked by the bot; the
        // consultation (sketch) meeting is. The customer's words are checked too, not only the model's summary.
        if (finalType !== 'sketch' && !isFollowUp) {
          const big = detectBigPiece(
            `${designDescription} ${placementSpot} ${await conversations.inboundText(conversationId)}`,
          );
          if (big) {
            return {
              status: 'needs_consultation',
              message: `זו עבודה שדורשת פגישת ייעוץ (${BIG_PIECE_LABELS[big]}). לא קובעים לה סשן קעקוע ולא נותנים מחיר. הסבר ללקוח בקצרה שנדרשת פגישת ייעוץ עם המקעקע, וקרא/י ל-call_staff עם consultation_alert.`,
            };
          }
        }

        const hasImage = () => conversations.hasInboundImage(conversationId);
        let hasInspirationPhoto = false;
        // The studio already has the piece for a next session or a touch-up: no inspiration photo needed.
        if (!customerDeclinedPhotos && finalType !== 'sketch' && !isFollowUp) {
          if (!(await hasImage())) {
            return {
              status: 'missing_inspiration_photo',
              message:
                'לא נמצאה תמונת השראה בהיסטוריית השיחה. אם הלקוח שלח תמונה ממש עכשיו, ייתכן שיש עיכוב קל בקליטה של מספר שניות. בקשו ממנו להמתין רגע, או בדקו איתו בנימוס אם הוא יכול לשלוח אותה שוב. אם הלקוח מסרב או אומר שאין לו תמונה, קראו לכלי זה שוב עם customerDeclinedPhotos: true.',
            };
          }
          hasInspirationPhoto = true;
        } else if (finalType === 'sketch') {
          hasInspirationPhoto = await hasImage();
        }

        // Checked before the hold exists: a move the state machine refuses must not leave an orphan hold.
        if (!canTransition(ctx.conversationState, 'AWAIT_PRICE_OFFER', 'bot')) {
          return {
            status: 'error',
            message: `לא ניתן לשריין משבצת בשלב הנוכחי של השיחה (${ctx.conversationState}). אל תאשר ללקוח שהתור נשמר; אם הלקוח רוצה לקבוע תור חדש, קרא ל-start_booking.`,
          };
        }
        const result = await holds.createPendingHold({
          customerId,
          staffId,
          date,
          timeSlot,
          durationHours: effectiveDuration,
          kind: holdKind(bookingScope, finalType),
          allowException,
          tattooDescription: holdDescription(
            finalType,
            cleanDesignDescription,
            cleanPlacementSpot,
          ),
        });
        if (result.status === 'slot_taken') {
          return {
            status: 'error',
            message:
              'המשבצת התפוסה בפועל בזמן הבדיקה החוזרת. הצע/י ללקוח משבצת אחרת ונסה/י שוב.',
          };
        }
        if (result.status === 'invalid_staff_id') {
          return {
            status: 'error',
            message:
              'staffId לא תקין — לעולם אל תמציאו או תעבירו שם אמן במקום מזהה. קחו את המזהה המדויק מהבלוק <studio_artists> (או מ-suggest_artists).',
          };
        }
        if (result.status === 'date_in_past') {
          return {
            status: 'error',
            message:
              'התאריך והשעה של התור כבר עברו — אי אפשר לקבוע תור בעבר. חזור/י לבלוק "הקשר זמן", חשב/י מחדש את התאריך, ואשר/י מועד עתידי מול הלקוח לפני קריאה חוזרת.',
          };
        }
        if (result.status === 'studio_closed') {
          return {
            status: 'error',
            message:
              'הסטודיו סגור בתאריך זה. הודע/י ללקוח בנימוס והצע/י מועד אחר.',
          };
        }
        await transitionState('AWAIT_PRICE_OFFER', {
          reason: 'collect_tattoo_info',
          extra: {
            status: 'staff_handling',
            tattooInfo: {
              appointmentType: finalType,
              designDescription: cleanDesignDescription,
              placementSpot: cleanPlacementSpot,
              staffId,
              date,
              timeSlot,
              durationHours: effectiveDuration,
              customerDeclinedPhotos,
              hasInspirationPhoto,
              ...(bookingScope ? { bookingScope } : {}),
              ...(touchUpTermsChosen
                ? { touchUpTerms: touchUpTermsChosen }
                : {}),
            },
          },
        });
        if (result.status === 'created') {
          const customer = await conversations.customer(customerId);
          // Links to the conversation, not the calendar: pricing happens on the inline card inside the thread.
          const isSketch = finalType === 'sketch';
          const note = followUpStaffNote(
            bookingScope,
            touchUpTermsChosen,
            (await services.projectPolicy.resolved()).depositPerSession,
          );
          await notifyStaff(
            note?.title ??
              (isSketch
                ? 'בקשת פגישת סקיצה חדשה — ממתינה לאישור'
                : 'בקשת הזמנה חדשה — ממתינה להצעת מחיר'),
            `${customer.name || 'לקוח'} מבקש/ת ${isSketch ? 'פגישת סקיצה עבור' : ''} ${cleanDesignDescription} (${cleanPlacementSpot}) בתאריך ${date} בשעה ${timeSlot}. ${note?.detail ?? 'הזן מחיר ומקדמה בכרטיס שבראש השיחה.'}`,
            'info',
            conversationLink(conversationId),
          );
          const artist = staffId ? await studio.staff(staffId) : null;
          const artistName = artist?.name || 'אמן הסטודיו';
          const text = isSketch
            ? DETERMINISTIC_TEMPLATES.sketchHeld({
                artistName,
                dateYmd: date,
                timeSlot,
              })
            : DETERMINISTIC_TEMPLATES.tattooHeld({
                artistName,
                dateYmd: date,
                timeSlot,
              });
          await sendDeterministicMessage(ctx, text);
        }
        // The people who come along: one more hold each, kept next to the first. Each is reported to the
        // model as it is, so the customer is never told about a booking that does not exist.
        const extras: string[] = [];
        for (const person of additionalSessions ?? []) {
          const personStaffId =
            resolveArtistId(await studio.activeArtists(), person.staffId) ??
            person.staffId;
          const personType = resolveBookingType(person.type, undefined);
          const personDesign = sanitizePromptText(
            person.designDescription || 'ייקבע בפגישה',
            300,
          );
          const personPlacement = sanitizePromptText(
            person.placementSpot || 'טרם נקבע',
            100,
          );
          const name = sanitizePromptText(person.personName, 60);
          const big =
            personType !== 'sketch'
              ? detectBigPiece(`${personDesign} ${personPlacement}`)
              : null;
          if (big) {
            extras.push(
              `${name}: לא נקבע. ${BIG_PIECE_LABELS[big]} דורש פגישת ייעוץ, העבר/י לצוות עם call_staff.`,
            );
            continue;
          }
          const held = await holds.createPendingHold({
            customerId,
            staffId: personStaffId,
            date: person.date,
            timeSlot: person.timeSlot,
            durationHours: holdDurationHours(personType, person.durationHours),
            kind: holdKind(undefined, personType),
            additional: true,
            tattooDescription: `עבור ${name}: ${holdDescription(personType, personDesign, personPlacement)}`,
          });
          if (held.status !== 'created' && held.status !== 'already_pending') {
            extras.push(
              `${name}: לא נקבע (${held.status}). הצע/י לו משבצת אחרת ואל תאשר/י שנקבע.`,
            );
            continue;
          }
          if (held.status === 'created') {
            const personArtist = await studio.staff(personStaffId);
            await notifyStaff(
              `בקשה נוספת באותה שיחה, עבור ${name} — ממתינה להצעת מחיר`,
              `${personDesign} (${personPlacement}) בתאריך ${person.date} בשעה ${person.timeSlot}. הלקוח קבע גם לעצמו, זה תור נפרד של ${name}.`,
              'info',
              conversationLink(conversationId),
            );
            const template =
              personType === 'sketch'
                ? DETERMINISTIC_TEMPLATES.sketchHeld
                : DETERMINISTIC_TEMPLATES.tattooHeld;
            await sendDeterministicMessage(
              ctx,
              template({
                artistName: personArtist?.name || 'אמן הסטודיו',
                dateYmd: person.date,
                timeSlot: person.timeSlot,
              }),
            );
          }
          extras.push(`${name}: נקלט (בקשה ממתינה לאישור הצוות).`);
        }
        const extrasNote =
          extras.length > 0
            ? ` תורים נוספים באותה קריאה:\n${extras.join('\n')}\nדווח/י ללקוח בדיוק מה נקלט ומה לא.`
            : '';

        return {
          status: 'success',
          message:
            result.status === 'already_pending'
              ? `כבר קיימת החזקה ממתינה על משבצת זו. הודע/י ללקוח שהפרטים נקלטו וצוות הסטודיו יאשר את ההזמנה.${extrasNote}`
              : `ההחזקה נוצרה בהצלחה כ"ממתינה". הודע/י ללקוח שהפרטים נקלטו וצוות הסטודיו יחזור אליו/ה לאישור ותשלום מקדמה. אין לאשר את ההזמנה בעצמך.${extrasNote}`,
          data: { appointmentId: result.appointmentId },
        };
      },
    ),
  };
}
