-- BC-173: the studio address is no longer a setting; the bot answers it from the FAQ (BC-172).
ALTER TABLE "settings" DROP COLUMN "address";
