-- BC-186: two answers of the owner, for every installation. Each is skipped where the question is already there.
INSERT INTO "faq" ("id", "question", "answer", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, v.question, v.answer, now() - v.ord * interval '1 second', now()
FROM (VALUES
  (1, 'אפשר לבוא עם מלווה?', 'כן, אפשר לבוא עם מלווה.'),
  (2, 'אפשר לשלם באשראי או בתשלומים?', 'כן, בסטודיו אפשר לשלם באשראי או בתשלומים.')
) AS v(ord, question, answer)
WHERE NOT EXISTS (SELECT 1 FROM "faq" f WHERE f."question" = v.question);
