import { Prisma } from '../../../generated/prisma/client.js';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import { z } from 'zod';
import {
  BOOKING_SCOPES,
  defaultBookingScope,
  touchUpTerms,
} from './booking/booking-scope.rules.js';
import type { ToolFactoryContext } from './bot-tool.tools.js';

/** The resting states a new booking can start from. */
const BOOKING_START_STATES: ConversationState[] = [
  'NEW',
  'COMPLETED',
  'AWAITING_APPOINTMENT',
  'PROJECT_IN_PROGRESS',
];

export function buildBaseTools(ctx: ToolFactoryContext) {
  const {
    conversationId,
    customerId,
    conversationState,
    waClient,
    customerPhone,
    transitionState,
    escalate,
    notifyStaff,
    sendPart,
    botTool,
    services,
  } = ctx;
  /** The next session of the piece under way: same project, a tattoo session, no track question. */
  async function startNextSession() {
    const project = await services.studio.nextSessionProject(conversationId);
    if (!project) {
      return {
        status: 'error',
        message:
          "ללקוח אין קעקוע שנמצא באמצע עבודה. אם הוא רוצה קעקוע חדש, קרא ל-start_booking עם scope 'new_project'.",
      };
    }
    await transitionState('COLLECTING_INFO', {
      reason: 'start_booking_next_session',
      extra: {
        activeProjectId: project.id,
        tattooInfo: { appointmentType: 'tattoo', bookingScope: 'next_session' },
      },
    });
    return {
      status: 'success',
      message: `קביעת הסשן הבא של "${String(project.title)}" החלה. זה סשן קעקוע באותו פרויקט: אל תשאל על פגישת ייעוץ. המשך באמן, מועדים ובדיקת זמינות, לפי המועד המומלץ בהקשר הפרויקט.`,
    };
  }

  /** A touch-up of a finished (or in-progress) piece, on the studio's terms. */
  async function startTouchUp() {
    const project = await services.studio.touchUpProject(
      conversationId,
      customerId,
    );
    if (!project) {
      return {
        status: 'error',
        message:
          "לא נמצא קעקוע קודם של הלקוח בסטודיו שאפשר לעשות לו טאץ'-אפ. שאל אם מדובר בקעקוע חדש, או קרא ל-call_staff.",
      };
    }
    const policy = await services.projectPolicy.resolved();
    const terms = touchUpTerms(
      policy.touchUp,
      project.completedAt?.toISOString() ?? null,
      new Date(),
    );
    if (terms === 'ask_staff') {
      await escalate(
        'touch_up_request',
        project.id,
        `הלקוח מבקש טאץ'-אפ ל"${String(project.title)}" ומדיניות הטאץ'-אפ עוד לא הוגדרה.`,
      );
      await notifyStaff(
        "בקשת טאץ'-אפ",
        `הלקוח מבקש טאץ'-אפ ל"${String(project.title)}". מדיניות הטאץ'-אפ של הסטודיו עוד לא הוגדרה, ולכן הבקשה עברה אליכם.`,
      );
      return {
        status: 'success',
        message:
          "הבקשה לטאץ'-אפ הועברה לצוות. אמור ללקוח בקצרה שהצוות יחזור אליו לגבי הטאץ'-אפ. אל תבטיח מחיר או מועד.",
      };
    }
    await transitionState('COLLECTING_INFO', {
      reason: 'start_booking_touch_up',
      extra: {
        activeProjectId: project.id,
        tattooInfo: {
          appointmentType: 'tattoo',
          bookingScope: 'touch_up',
          touchUpTerms: terms,
        },
      },
    });
    return {
      status: 'success',
      message:
        terms === 'free'
          ? `קביעת טאץ'-אפ ל"${String(project.title)}" החלה. הטאץ'-אפ בתקופה שבה הוא ללא עלות לפי מדיניות הסטודיו. המשך באמן ומועד.`
          : `קביעת טאץ'-אפ ל"${String(project.title)}" החלה. הטאץ'-אפ בתשלום לפי מדיניות הסטודיו, והצוות יתמחר אותו. המשך באמן ומועד, ואל תנקוב במחיר.`,
    };
  }

  return {
    start_booking: botTool(
      "מתחיל תהליך תיאום תור. קרא לכלי אך ורק כשהלקוח מביע במפורש רצון לקבוע. scope: 'new_project' לקעקוע חדש ונפרד, 'next_session' לסשן הבא של קעקוע שבאמצע עבודה, 'touch_up' לטאץ'-אפ של קעקוע קיים. אם לא ברור, שאל את הלקוח.",
      z.object({
        scope: z
          .enum(BOOKING_SCOPES)
          .optional()
          .describe(
            'ברירת מחדל: next_session כשהלקוח באמצע פרויקט, אחרת new_project',
          ),
      }),
      async ({ scope }) => {
        if (!BOOKING_START_STATES.includes(conversationState)) {
          return {
            status: 'error',
            message: `השיחה כבר נמצאת בתהליך עבודה פעיל במצב ${conversationState}.`,
          };
        }
        const effective = scope ?? defaultBookingScope(conversationState);
        if (effective === 'next_session') return startNextSession();
        if (effective === 'touch_up') return startTouchUp();

        // A new booking is a new project (a second tattoo next to an upcoming one included).
        await services.inquiry.ensure(conversationId, customerId, 'new');
        await transitionState('WANTS_TO_BOOK', {
          reason: 'start_booking',
          extra: { tattooInfo: Prisma.DbNull },
        });
        return {
          status: 'success',
          message:
            'תהליך התיאום החל ומצב השיחה עודכן ל-WANTS_TO_BOOK. הצג ללקוח בטבעיות את שתי האפשרויות: פגישת ייעוץ וסקיצה אישית בסטודיו (עד שעה) או סשן קעקוע ישיר.',
        };
      },
    ),

    choose_booking_track: botTool(
      'מגדיר את מסלול התיאום שנבחר (sketch לפגישת סקיצה וייעוץ עד שעה, או tattoo לסשן קעקוע ישיר) ומעביר את השיחה לשלב איסוף הפרטים (COLLECTING_INFO). קרא לכלי ברגע שהלקוח בוחר כיוון, או כשמוסר פרטים על מועד או רעיון.',
      z.object({
        track: z
          .enum(['sketch', 'tattoo'])
          .describe('סוג התור שנבחר: sketch לסקיצה/ייעוץ, tattoo לקעקוע ישיר'),
        customerAskedForConsultation: z
          .boolean()
          .optional()
          .describe(
            'true רק אם הלקוח ביקש במפורש פגישת ייעוץ נוספת, אחרי שכבר עבר ייעוץ בפרויקט הזה',
          ),
      }),
      async ({ track, customerAskedForConsultation }) => {
        // After a consultation the project is already active and the tattoo continues it.
        const projectId = await services.inquiry.ensure(
          conversationId,
          customerId,
          'continue',
        );
        if (
          track === 'sketch' &&
          !customerAskedForConsultation &&
          (await services.studio.hadConsultation(projectId))
        ) {
          return {
            status: 'error',
            message:
              'הלקוח כבר עבר פגישת ייעוץ בפרויקט הזה, והמסלול הוא סשן קעקוע: קרא שוב עם tattoo. רק אם הלקוח ביקש במפורש ייעוץ נוסף, קרא עם sketch ו-customerAskedForConsultation: true.',
          };
        }
        await transitionState('COLLECTING_INFO', {
          reason: 'choose_booking_track',
          extra: { tattooInfo: { appointmentType: track } },
        });
        return {
          status: 'success',
          message: `מסלול התיאום נקבע כ-${track === 'sketch' ? 'פגישת סקיצה וייעוץ (עד שעה)' : 'סשן קעקוע ישיר'} ומצב השיחה עודכן ל-COLLECTING_INFO. המשך כעת בבירור אמן, מועדים ובדיקת זמינות לפי כללי COLLECTING_INFO.`,
        };
      },
    ),

    send_message: botTool(
      'שולח הודעת וואטסאפ נפרדת מיד, מבלי לסיים את התור שלך — לשימוש בתשובות מרובות-חלקים בלבד (למשל: תחילה פרופיל אמן, אחר כך שאלת המשך). אל תגזימו בשימוש.',
      z.object({
        text: z.string().min(1).describe('טקסט ההודעה שתישלח כבועה נפרדת'),
      }),
      async ({ text }) => {
        if (!waClient || !customerPhone) {
          return {
            status: 'error',
            message:
              'לא ניתן לשלוח הודעה נפרדת כרגע — המשך/י עם תשובה סופית אחת בלבד.',
          };
        }
        const outcome = await sendPart(text);
        if (outcome.status === 'leak') {
          return {
            status: 'error',
            message:
              'ההודעה לא נשלחה: היא כוללת טקסט פנימי. השיחה מועברת לצוות. אל תכתוב עוד דבר.',
          };
        }
        if (outcome.status === 'not_sent') {
          return {
            status: 'error',
            message:
              outcome.why === 'stale'
                ? 'ההודעה לא נשלחה: השיחה השתנתה בינתיים או שהצוות לקח אותה. סיים את התור בלי תשובה נוספת.'
                : 'ההודעה ריקה ולא נשלחה.',
          };
        }
        if (outcome.depositHeld) {
          return {
            status: 'success',
            message:
              'רק הצוות מחליט מה קורה למקדמה: המשפט על המקדמה לא נשלח, והלקוח קיבל הודעה שהצוות יחזור אליו. השיחה הועברה לצוות. אל תכתוב עוד דבר.',
          };
        }
        return {
          status: 'success',
          message:
            'ההודעה כבר נשלחה ללקוח בוואצאפ! אל תציין/תחזור על תוכן הודעה זו בתשובתך הסופית. המשך ישירות לשלב הבא או סיים את התור.',
        };
      },
    ),
  };
}
