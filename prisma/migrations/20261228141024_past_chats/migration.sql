-- CreateEnum
CREATE TYPE "PastMessageKind" AS ENUM ('text', 'image', 'video', 'audio', 'document', 'sticker', 'location', 'contact', 'other');

-- CreateTable
CREATE TABLE "past_chats" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT,
    "profileName" TEXT,
    "conversationId" TEXT,
    "messageCount" INTEGER NOT NULL DEFAULT 0,
    "lastMessageAt" TIMESTAMPTZ NOT NULL,
    "lastMessageKind" "PastMessageKind" NOT NULL,
    "lastMessageBody" TEXT,
    "lastMessageFromStudio" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "past_chats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "past_messages" (
    "id" TEXT NOT NULL,
    "pastChatId" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "fromStudio" BOOLEAN NOT NULL,
    "kind" "PastMessageKind" NOT NULL,
    "body" TEXT,
    "sentAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "past_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "past_chats_phone_key" ON "past_chats"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "past_chats_conversationId_key" ON "past_chats"("conversationId");

-- CreateIndex
CREATE INDEX "past_chats_lastMessageAt_idx" ON "past_chats"("lastMessageAt");

-- CreateIndex
CREATE INDEX "past_messages_pastChatId_sentAt_idx" ON "past_messages"("pastChatId", "sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "past_messages_pastChatId_sourceKey_key" ON "past_messages"("pastChatId", "sourceKey");

-- AddForeignKey
ALTER TABLE "past_chats" ADD CONSTRAINT "past_chats_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "past_messages" ADD CONSTRAINT "past_messages_pastChatId_fkey" FOREIGN KEY ("pastChatId") REFERENCES "past_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A conversation's row says which past chat belongs to it, so joining one is a change of that conversation in the live
-- change log (BC-067). Only when it is joined: a past chat goes with its conversation, whose own deletion is logged.
CREATE FUNCTION log_past_chat_join() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "change_log" ("entity", "entityId", "op") VALUES ('conversation', NEW."conversationId", 'upsert');
  PERFORM pg_notify('change_log', '');
  RETURN NULL;
END;
$$;
CREATE TRIGGER "past_chats_join_change_log" AFTER UPDATE OF "conversationId" ON "past_chats" FOR EACH ROW WHEN (NEW."conversationId" IS NOT NULL) EXECUTE FUNCTION log_past_chat_join();
