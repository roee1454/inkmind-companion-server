-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "archivedAt" TIMESTAMPTZ,
ADD COLUMN     "markedUnread" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "customerReaction" TEXT,
ADD COLUMN     "studioReaction" TEXT;

-- CreateTable
CREATE TABLE "conversation_preferences" (
    "conversationId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "pinnedAt" TIMESTAMPTZ,
    "mutedAt" TIMESTAMPTZ,

    CONSTRAINT "conversation_preferences_pkey" PRIMARY KEY ("conversationId","staffId")
);

-- CreateIndex
CREATE INDEX "conversation_preferences_staffId_idx" ON "conversation_preferences"("staffId");

-- AddForeignKey
ALTER TABLE "conversation_preferences" ADD CONSTRAINT "conversation_preferences_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_preferences" ADD CONSTRAINT "conversation_preferences_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The inbox rows carry who pinned and muted a conversation, so a change here is a change of the conversation in the
-- live change log (BC-067). Only on INSERT and UPDATE: a row goes only with its conversation or its staff member, and an
-- "upsert" logged while the conversation is being deleted would hide its deletion from the apps.
CREATE FUNCTION log_conversation_preference_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "change_log" ("entity", "entityId", "op") VALUES ('conversation', NEW."conversationId", 'upsert');
  PERFORM pg_notify('change_log', '');
  RETURN NULL;
END;
$$;
CREATE TRIGGER "conversation_preferences_change_log" AFTER INSERT OR UPDATE ON "conversation_preferences" FOR EACH ROW EXECUTE FUNCTION log_conversation_preference_change();

-- BC-198: a reaction was a message of its own until now. The last one of each customer message lands on the message it
-- points at; the old rows stay, and the API no longer lists them.
UPDATE "messages" AS target SET "customerReaction" = last_reaction."body"
FROM (
  SELECT DISTINCT ON ("conversationId", "replyToWamid") "conversationId", "replyToWamid", "body"
  FROM "messages"
  WHERE "type" = 'reaction' AND "direction" = 'inbound' AND "replyToWamid" IS NOT NULL AND COALESCE("body", '') <> ''
  ORDER BY "conversationId", "replyToWamid", "timestamp" DESC, "id" DESC
) AS last_reaction
WHERE target."whatsappMessageId" = last_reaction."replyToWamid" AND target."conversationId" = last_reaction."conversationId";
