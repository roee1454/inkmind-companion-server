-- BC-172: every installation also starts with the studio's address. Skipped where the question is already there.
INSERT INTO "faq" ("id", "question", "answer", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'מה הכתובת של הסטודיו?', 'הכתובת היא רחוב הדקל 30, שוהם מרקט בקומה מינוס 1.', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM "faq" WHERE "question" = 'מה הכתובת של הסטודיו?');
