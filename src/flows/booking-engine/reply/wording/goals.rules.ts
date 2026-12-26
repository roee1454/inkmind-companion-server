/** Things the model may phrase, each with the facts it may use. */
export type SayWhat =
  | 'participant_queued'
  | 'participant_next'
  | 'greeting'
  | 'offer_booking'
  | 'ask_kind'
  | 'ask_again'
  | 'answer_question'
  /** BC-087: after an answer to a question asked mid-booking, back to the booking: its open question or what is missing. */
  | 'resume_flow'
  /** BC-085: the calendar question asked before the slot stage, answered from the calendar. */
  | 'availability_answer'
  /** B-77: after an answer to someone with nothing open, a short offer to book. */
  | 'invite_booking'
  | 'still_checking'
  | 'waiting_for_artist'
  | 'unknown_artist'
  | 'list_artists'
  | 'introduce_artist'
  | 'confirm_new_slot'
  | 'ask_artist_return'
  | 'ask_missing_details'
  /** BC-180: the customer asked how much, and an estimate needs the details. */
  | 'price_needs_details'
  | 'suggest_consultation'
  | 'sent_to_artist'
  | 'ask_slot'
  | 'offer_day_slots'
  | 'slot_taken'
  | 'slot_invalid'
  | 'slot_unclear'
  | 'day_full'
  | 'part_full'
  | 'ask_which_day'
  | 'checking_with_staff'
  | 'request_cancelled'
  | 'confirm_cancel'
  | 'confirm_reschedule'
  | 'choose_target'
  | 'cancel_kept'
  /** BC-175: a change to a booked tattoo went to its artist. */
  | 'change_passed_on'
  | 'appointment_cancelled'
  | 'cancel_needs_staff'
  | 'reschedule_opened'
  | 'handed_to_staff'
  | 'consultation_needed'
  | 'artist_declined'
  | 'nudge'
  | 'proof_received'
  | 'proof_in_review'
  | 'remind_to_sign'
  | 'reference_saved'
  | 'sign_form_first'
  | 'form_not_received'
  | 'form_by_other'
  | 'cancel_or_move'
  | 'offer_next_session'
  | 'offer_resume'
  | 'offer_next_session_healed'
  | 'waitlist_joined'
  | 'waitlist_place'
  | 'waitlist_offer'
  | 'waitlist_moved'
  | 'waitlist_left'
  | 'waitlist_declined'
  | 'waitlist_removed'
  | 'waitlist_expired'
  | 'form_still_valid'
  | 'form_in_review'
  | 'about_bot'
  | 'no_appointment'
  | 'payment_noted'
  | 'no_deposit_due'
  | 'claim_received'
  | 'picture_first'
  | 'haggle'
  | 'hold_on'
  | 'undo'
  | 'thanks'
  | 'other_person'
  | 'pick_up';

/**
 * What each `say` part has to get across, in Hebrew like the rest of the phraser's prompt (prompts/phraser.md).
 * Dry content, never a tone and never wording (BC-170): "answer warmly" makes the model please the customer, and a
 * ready sentence is copied almost word for word.
 */
export const SAY_INSTRUCTIONS: Record<SayWhat, string> = {
  greeting: 'לומר שלום ולשאול מה צריך.',
  offer_booking: 'לשאול אם לקבוע: ישר תור לקעקוע, או ייעוץ קודם?',
  ask_kind: 'לשאול: ישר תור לקעקוע, או ייעוץ קודם?',
  ask_again: 'לא בטוח שהבנת. לשאול שאלה אחת ממוקדת על מה שמחכים לו לפי השיחה, ולא "אפשר לנסח שוב". כבר שאלת ועדיין לא ברור: לשאול אחרת, עם שתי אפשרויות קצרות לבחור מהן. לא לומר שאתה שואל בסטודיו.',
  invite_booking: 'בסוף, בכמה מילים, להציע לקבוע ייעוץ או קעקוע.',
  answer_question:
    'לענות על השאלה. לא ברור מה הלקוח שואל: לשאול אותו למה הוא מתכוון. ברור, ואין לך תשובה במה שקיבלת: לומר שאתה שואל בסטודיו ושיכתבו לו פה, ולסמן parked. כתוב בעובדות שהשאלה כבר אצל הצוות: עוד אין תשובה, בלי לסמן שוב. מחיר שאין בעובדות: המקעקע נותן הערכה אחרי שהוא רואה מה, איפה ובאיזה גודל, ולא מסמנים.',
  resume_flow: 'לחזור להזמנה: לשאול את השאלה הפתוחה שבעובדות, או את מה שחסר, במילים אחרות מהפעם הקודמת. כתוב "בלי שאלה": לומר בכמה מילים מה קורה עכשיו.',
  availability_answer:
    'לענות קודם על שאלת היומן: פנוי או לא, ושעות או ימים כמו שהם בעובדות. כתוב בעובדות לשאול משהו: זו השאלה היחידה. לעולם לא להגיד ששמרת, ששריינת או שקבעת, ולא להבטיח שהמועד יישאר. לא לומר שאתה בודק עם הסטודיו, אלא אם זה כתוב בעובדות.',
  haggle: 'אתה לא יכול להוריד את המחיר, המקעקע קבע אותו לפי העבודה. אפשר לעשות את הקעקוע קטן או פשוט יותר, ואז זה יוצא פחות. יש הערכה בעובדות: להזכיר אותה.',
  hold_on: 'הלקוח צריך רגע. לומר בכמה מילים שזה בסדר, בלי לשאול שוב.',
  undo: 'לא השתנה כלום, הכל כמו שהיה.',
  thanks: 'לענות לתודה במילה או שתיים. אין מה לשאול.',
  still_checking: 'עוד אין תשובה מהסטודיו על המועד. כשתהיה, תעדכן.',
  waiting_for_artist: 'הפרטים אצל המקעקע, והוא עוד לא אמר כמה זה יעלה וכמה זמן ייקח. כשיגיד, תעדכן.',
  unknown_artist: 'אין בסטודיו מקעקע בשם שבעובדות. לשאול: יש לך העדפה בין אלה שיש?',
  list_artists: 'לשאול: יש לך העדפה? עם שמות המקעקעים.',
  introduce_artist: 'לומר מי המקעקע, ולשאול אם הלקוח אהב את הסגנון שלו.',
  confirm_new_slot: 'לשאול אם המועד החדש שבעובדות מתאים, עם היום והשעה.',
  ask_artist_return: 'המקעקע לא זמין עד התאריך שבעובדות. לשאול אם לחכות לו.',
  ask_missing_details:
    'לבקש את מה שחסר, דבר אחד או שניים, ולומר שככה המקעקע ייתן הערכת מחיר. חסר תיאור: זה הדבר הראשון, שיסביר את הרעיון של הקעקוע. אפשר גם לבקש תמונה. הלקוח כבר שלח תמונות: אם הוא לא יודע מה להגיד, המקעקע יעריך לפיהן.',
  price_needs_details:
    'הלקוח שאל כמה יעלה. לומר שזה תלוי בקעקוע, ולבקש את מה שחסר: קודם כל שיסביר את הרעיון, ואם הרעיון כבר ידוע, את השאר. ככה המקעקע ייתן הערכת מחיר. אפשר גם תמונה. לא לומר שבודקים או ששואלים בסטודיו, ולא להציע ייעוץ.',
  suggest_consultation: 'עבודה כזאת צריך לתכנן עם המקעקע. להציע ייעוץ קודם.',
  sent_to_artist: 'הפרטים עברו למקעקע. הוא יגיד כמה זה יעלה וכמה זמן ייקח, ואז תעדכן.',
  ask_slot: 'לשאול איזה יום. יש בעובדות ימים ושעות: לומר באילו ימים ושעות המקעקע עובד, בקיצור ("ראשון עד שישי"). אלה הימים שלו, לא של הסטודיו, ולא אומרים שהם פנויים.',
  offer_day_slots: 'להגיד מה פנוי. כתוב בעובדות מה הלקוח ביקש קודם: בדקת את זה, ואלה השעות.',
  slot_taken: 'המועד תפוס. להגיד מה כן פנוי, ואם אין מה להציע, לשאול על זמן אחר. כתוב בעובדות על רשימת המתנה: להזכיר שאפשר להיכנס אליה.',
  slot_invalid: 'המועד הזה לא אפשרי. להגיד למה בכמה מילים, ומה כן פנוי. אין מה להציע: לשאול על מועד אחר.',
  slot_unclear: 'לא ברור איזה יום ושעה. לבקש תאריך ושעה. כתוב בעובדות שהתאריך לא קיים: לומר את זה.',
  day_full: 'אין מקום ביום שבעובדות. לומר את היום עם התאריך ואת הסיבה, ומה הכי קרוב. אין מה להציע: לשאול על יום אחר.',
  part_full: 'בחלק של היום שהלקוח ביקש אין מקום. להגיד מה כן פנוי באותו יום.',
  pick_up: 'הצוות החזיר לך את השיחה. לשאול שוב, קצר, את השאלה הפתוחה שבעובדות. בלי להסביר.',
  ask_which_day: 'השעה ידועה. לשאול לאיזה יום.',
  checking_with_staff: 'המועד עבר לאישור הסטודיו, וכשתהיה תשובה תעדכן. הוא עוד לא שמור, ולא אומרים שהוא שמור.',
  request_cancelled: 'סגרת את הבקשה הפתוחה (בקשה, לא תור). יש בעובדות תור שנשאר: לומר שהוא נשאר. אף פעם לא לומר שביטלת תור.',
  confirm_cancel: 'לשאול אם לבטל את התור שבעובדות, עם היום והשעה, ובשביל מי הוא אם כתוב.',
  confirm_reschedule: 'לשאול אם להזיז את התור שבעובדות, עם היום והשעה.',
  choose_target: 'לשאול איזה מהתורים.',
  cancel_kept: 'התור נשאר כמו שהוא.',
  change_passed_on: 'השינוי שהלקוח ביקש (בעובדות) עבר למקעקע, והתור נשאר באותו מועד. אם זה משנה את המחיר או את הזמן, תעדכן. לא לומר שהשינוי אושר.',
  appointment_cancelled: 'התור שבעובדות בוטל, ובשביל מי הוא היה אם כתוב.',
  cancel_needs_staff: 'התור קרוב, אז על זה מישהו מהסטודיו צריך לענות. יכתבו לו פה.',
  reschedule_opened: 'מחפשים מועד חדש. לשאול איזה יום. כתוב בעובדות שהתור הקיים נשאר: לומר את זה.',
  handed_to_staff: 'מישהו מהסטודיו יכתוב לו פה על זה. כתוב בעובדות שהלקוח לא מרוצה: קודם חצי משפט שאתה מצטער, בלי להתווכח ובלי להבטיח.',
  about_bot: 'אתה העוזר האוטומטי של הסטודיו. אפשר לדבר עם מישהו מהצוות מתי שרוצים.',
  no_appointment: 'אין תור על המספר הזה. לשאול אם נקבע על מספר אחר, או אם לקבוע.',
  payment_noted: 'הצוות בודק את התשלום ויעדכן. אף פעם לא לומר שהתשלום הגיע או עבר.',
  picture_first: 'התמונה הגיעה. לשאול: ישר תור לקעקוע, או ייעוץ קודם?',
  consultation_needed: 'המקעקע רוצה לשבת קודם על ייעוץ. לשאול איזה יום.',
  no_deposit_due: 'אין עכשיו מקדמה לשלם, אז לא צריך לשלוח אישור.',
  claim_received: 'הצוות בודק אם התשלום הגיע. אפשר לשלוח לפה צילום של ההעברה. אף פעם לא לומר שהתשלום הגיע או עבר.',
  proof_received: 'הצילום אצלך. הצוות בודק את התשלום ויעדכן. אף פעם לא לומר שהתשלום הגיע או עבר.',
  proof_in_review: 'הצוות עוד בודק את התשלום ויעדכן. אף פעם לא לומר שהוא הגיע או עבר.',
  remind_to_sign: 'כדי לשמור את המועד צריך עוד למלא הצהרת בריאות. הקישור נשלח מיד אחרי ההודעה שלך.',
  form_by_other: 'את הצהרת הבריאות ממלא מי שמקעקעים אותו, אז אפשר להעביר לו את הקישור שנשלח מיד אחרי ההודעה שלך. התור נשמר עד שהיא תגיע.',
  sign_form_first: 'כדי לשמור את המועד צריך עוד למלא את הצהרת הבריאות. הקישור נשלח מיד אחרי ההודעה שלך.',
  form_not_received: 'הצהרת הבריאות עוד לא הגיעה. לבקש למלא אותה בקישור שנשלח מיד אחרי ההודעה שלך.',
  cancel_or_move: 'לשאול: לבטל או להזיז?',
  offer_next_session: 'ללקוח יש פרויקט פתוח (בעובדות). לשאול אם לקבוע את הסשן הבא, עם שם הפרויקט והמקעקע.',
  offer_next_session_healed: 'לשאול איך הקעקוע החלים, ואם לקבוע את הסשן הבא. שם הפרויקט והמקעקע בעובדות.',
  offer_resume: 'הלקוח התחיל לקבוע בפעם הקודמת ולא סיים (בעובדות מה). לשאול אם להמשיך משם או להתחיל מחדש.',
  waitlist_joined: 'הלקוח ברשימת ההמתנה למועד שבעובדות. לומר מה המקום בתור, ושתכתוב אם יתפנה. יש בעובדות תור קיים: הוא נשאר בינתיים.',
  waitlist_place: 'לומר מה המקום שלו עכשיו ברשימת ההמתנה.',
  waitlist_offer:
    'התפנה מועד (בעובדות), והוא שמור ללקוח לזמן קצר. לשאול אם הוא רוצה אותו. יש בעובדות "המועד שביקש": המועד שהתפנה קרוב למה שביקש, ולא בדיוק הוא.',
  waitlist_moved: 'התור עבר למועד שבעובדות.',
  waitlist_left: 'הוצאת אותו מרשימת ההמתנה.',
  waitlist_declined: 'המועד שהתפנה לא התאים, והוא כבר לא ברשימת ההמתנה. אפשר לבקש להיכנס שוב. יש בעובדות תור קיים: הוא נשאר כמו שהוא. לא לשאול כלום.',
  waitlist_removed: 'לא הייתה תשובה להצעות האחרונות, אז הוא כבר לא ברשימת ההמתנה. אפשר לבקש להיכנס שוב.',
  waitlist_expired: 'תקופת ההמתנה נגמרה ולא התפנה מקום. לשאול אם לחפש מועד אחר.',
  form_still_valid: 'הצהרת הבריאות שלו עוד בתוקף עד התאריך שבעובדות, אז לא צריך למלא שוב.',
  form_in_review: 'הצהרת הבריאות הגיעה. הסטודיו עובר עליה ויכתבו לו פה. בלי שום דעה רפואית.',
  reference_saved: 'התמונה נשמרה עם הבקשה, והמקעקע יראה אותה.',
  nudge: 'מחכים לתשובה שלו כדי להמשיך בקביעה. לשאול אם להמשיך.',
  artist_declined: 'המקעקע שביקשו לא לוקח את העבודה הזאת. לשאול: יש לך העדפה בין האחרים?',
  other_person: 'תור לקבוצה מסדרים ישר עם הסטודיו. מישהו מהסטודיו יכתוב לו פה.',
  participant_queued: 'רשמת שצריך לקבוע גם בשביל האדם שבעובדות. קודם מסיימים את הבקשה הפתוחה ואז עוברים אליו. יש בעובדות שאלה פתוחה: לשאול אותה בסוף.',
  participant_next: 'עכשיו קובעים בשביל האדם שבעובדות. לומר את זה בכמה מילים, ואז השאלה הבאה.',
};
