-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "audioDurationMs" INTEGER,
ADD COLUMN     "audioWaveform" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "playbackKey" TEXT,
ADD COLUMN     "transcript" TEXT;

-- BC-070: a voice note's transcript was kept in `body`, so the app showed it as the customer's text. It moves to
-- `transcript`, which only the bot reads; an audio message has no text of its own (WhatsApp audio has no caption).
UPDATE "messages" SET "transcript" = "body", "body" = '' WHERE "type" = 'audio' AND COALESCE("body", '') <> '';
