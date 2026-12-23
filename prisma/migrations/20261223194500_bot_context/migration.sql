-- BC-120: the studio's own context for the bot.
ALTER TABLE "settings" ADD COLUMN "botContext" TEXT NOT NULL DEFAULT '';
