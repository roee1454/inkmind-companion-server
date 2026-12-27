-- BC-176: the studio's review links, for every installation and wherever none was set.
ALTER TABLE "settings"
  ALTER COLUMN "googleReviewLink" SET DEFAULT 'https://share.google/0dS770x25tY9SrLVf',
  ALTER COLUMN "easyReviewLink" SET DEFAULT 'https://easy.co.il/en/page/10068219';
UPDATE "settings" SET "googleReviewLink" = DEFAULT WHERE COALESCE(TRIM("googleReviewLink"), '') = '';
UPDATE "settings" SET "easyReviewLink" = DEFAULT WHERE COALESCE(TRIM("easyReviewLink"), '') = '';

-- BC-177: two texts that follow "the appointment is set". An installation that has them keeps its own.
ALTER TABLE "settings" ALTER COLUMN "botTexts" SET DEFAULT '{"slotConfirmation": "רק מוודא: {kind} עם {artist}, יום {weekday} {date} בשעה {time}. מתאים לך?", "depositNotice": "אחרי אישור המועד יש מקדמה של {deposit}.", "healthFormRequest": "שריינתי לך את המועד. כדי לאשר אותו צריך למלא הצהרת בריאות קצרה: {link}", "paymentDetails": "המקדמה היא {deposit}. אפשר לשלם כך: {paymentInstructions}. אחרי התשלום אפשר לשלוח כאן צילום של האישור.", "bookingConfirmed": "התור נקבע: {kind} עם {artist}, יום {weekday} {date} בשעה {time}. נתראה!", "holdReminder": "תזכורת: המועד שלך ביום {weekday} {date} עדיין משוריין, והוא ישתחרר בעוד {hoursLeft} שעות אם מה שחסר לא יושלם.", "holdExpired": "המועד שהיה משוריין לך ביום {weekday} {date} שוחרר, כי מה שחסר לא הושלם בזמן. אם מתאים לך, אמצא לך מועד חדש.", "appointmentReminder": "תזכורת: נתראה ביום {weekday} {date} בשעה {time} עם {artist}.", "studioCancelled": "אני מצטער מאוד, הסטודיו נאלץ לבטל את התור שלך ביום {weekday} {date} בשעה {time} עם {artist}. אשמח לקבוע לך מועד אחר.", "staffHoldAck": "קיבלתי 🖤 ההודעה שלך כבר אצל הצוות, ומישהו מהסטודיו יענה לך כאן בהקדם.", "arrivalInfo": "📍 הדקל 30, שוהם, במתחם שוהם מרקט, קומה מינוס 1. יש חניה בשפע.", "tattooPreparation": "לקראת הקעקוע: לאכול, לשתות ולישון טוב ביום שלפני, בלי אלכוהול ובלי סמים ביום שלפני וביום עצמו. אם יש תרופות קבועות, אנטיביוטיקה או מדללי דם, או שינוי בגודל, במיקום או בסקיצה, חשוב לעדכן אותי מראש."}';
UPDATE "settings" SET "botTexts" = '{"arrivalInfo": "📍 הדקל 30, שוהם, במתחם שוהם מרקט, קומה מינוס 1. יש חניה בשפע.", "tattooPreparation": "לקראת הקעקוע: לאכול, לשתות ולישון טוב ביום שלפני, בלי אלכוהול ובלי סמים ביום שלפני וביום עצמו. אם יש תרופות קבועות, אנטיביוטיקה או מדללי דם, או שינוי בגודל, במיקום או בסקיצה, חשוב לעדכן אותי מראש."}'::jsonb || "botTexts";

-- BC-178: the address answer comes with a location pin, unless the studio wrote another address there.
ALTER TABLE "faq" ADD COLUMN "location" JSONB;
UPDATE "faq" SET "location" = '{"latitude": 32.006199, "longitude": 34.951401, "name": "Ink Mind Tattoo & Piercing", "address": "הדקל 30, שוהם"}' WHERE "question" = 'מה הכתובת של הסטודיו?' AND "answer" LIKE '%הדקל 30%';
