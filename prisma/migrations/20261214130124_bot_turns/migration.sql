-- CreateEnum
CREATE TYPE "BotTurnOutcome" AS ENUM ('sent', 'draft_sent', 'draft_edited', 'draft_discarded', 'handed_off', 'silent');

-- CreateTable
CREATE TABLE "bot_turns" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "messageId" TEXT,
    "focusEntity" TEXT,
    "focusId" TEXT,
    "focusState" TEXT,
    "question" JSONB,
    "interpretation" JSONB,
    "decision" JSONB NOT NULL,
    "outcome" "BotTurnOutcome",
    "replyText" TEXT,
    "staffText" TEXT,
    "costUsd" DECIMAL(10,6),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "bot_turns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bot_turns_conversationId_createdAt_idx" ON "bot_turns"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "bot_turns_outcome_createdAt_idx" ON "bot_turns"("outcome", "createdAt");

-- AddForeignKey
ALTER TABLE "bot_turns" ADD CONSTRAINT "bot_turns_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bot_turns" ADD CONSTRAINT "bot_turns_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
