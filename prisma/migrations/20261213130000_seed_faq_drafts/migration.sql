-- Four FAQ answers the bot lacked (card payment, aftercare, lateness, a companion), approved by the owner
-- as a first draft on 2026-12-13. Studio data like any other FAQ: edit or delete them in the app.
-- Skipped for a question the studio already has.
INSERT INTO "faq" ("id", "question", "answer", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, v.question, v.answer, now() + v.ord * interval '1 second', now()
FROM (VALUES
  (1, 'אפשר לשלם בכרטיס אשראי?',
   'את המקדמה משלמים בביט או בהעברה בנקאית, והפרטים נשלחים אחרי שהצוות מאשר את התור. את יתרת התשלום ביום הקעקוע אפשר לשלם במזומן, בביט או בכרטיס אשראי.'),
  (2, 'איך מטפלים בקעקוע אחרי שעושים אותו?',
   'האמן נותן הנחיות ביום הקעקוע, ובגדול: משאירים את התחבושת כמה שעות, שוטפים בעדינות במים וסבון בלי ריח, מורחים שכבה דקה של משחה שהאמן ממליץ עליה, לא מגרדים ולא מקלפים, ונמנעים משמש, בריכה, ים וסאונה בשבועיים-שלושה הראשונים. אם יש אדמומיות שמתפשטת, חום או מוגלה, פונים לרופא ומעדכנים את הצוות.'),
  (3, 'מה קורה אם אני מאחר לתור?',
   'כדאי להודיע לנו כמה שיותר מוקדם. עד 15 דקות איחור בדרך כלל אפשר להמשיך כרגיל. מעבר לזה האמן עשוי לקצר את הסשן או לדחות אותו, והמקדמה כפופה למדיניות הביטולים של הסטודיו.'),
  (4, 'אפשר להגיע עם חבר או חברה?',
   'אפשר להגיע עם מלווה אחד, והוא מוזמן לחכות בסטודיו. אם גם החבר רוצה לקעקע, כל אחד מקבל תור משלו, ואפשר לקבוע לשניכם כאן באותה שיחה.')
) AS v(ord, question, answer)
WHERE NOT EXISTS (SELECT 1 FROM "faq" f WHERE f."question" = v.question);
