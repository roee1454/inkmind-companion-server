-- CreateEnum
CREATE TYPE "ParkedQuestionTopic" AS ENUM ('parking', 'what_to_bring', 'location_access', 'studio_policy', 'aftercare', 'artist', 'other');

-- CreateEnum
CREATE TYPE "ParkedQuestionState" AS ENUM ('open', 'reminded', 'escalated', 'answered', 'resolved', 'cancelled');

-- CreateEnum
CREATE TYPE "ParkedQuestionResolution" AS ENUM ('answered_in_chat', 'not_needed', 'draft_discarded');

-- AlterEnum
ALTER TYPE "StateEntity" ADD VALUE 'parked_questions';

-- AlterTable
ALTER TABLE "settings" ADD COLUMN     "parkUnknownQuestions" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "parkedQuestionEscalateHours" INTEGER NOT NULL DEFAULT 6,
ADD COLUMN     "parkedQuestionReminderHours" INTEGER NOT NULL DEFAULT 2;

-- CreateTable
CREATE TABLE "parked_questions" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "bookingRequestId" TEXT,
    "botTurnId" TEXT,
    "messageId" TEXT,
    "topic" "ParkedQuestionTopic" NOT NULL,
    "topicKey" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "customerWords" TEXT,
    "state" "ParkedQuestionState" NOT NULL DEFAULT 'open',
    "version" INTEGER NOT NULL DEFAULT 0,
    "askCount" INTEGER NOT NULL DEFAULT 1,
    "lastAskedAt" TIMESTAMPTZ NOT NULL,
    "lastNoticeAt" TIMESTAMPTZ NOT NULL,
    "answerText" TEXT,
    "answerMessageId" TEXT,
    "answeredById" TEXT,
    "answeredAt" TIMESTAMPTZ,
    "resolution" "ParkedQuestionResolution",
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "parked_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "parked_questions_answerMessageId_key" ON "parked_questions"("answerMessageId");

-- CreateIndex
CREATE INDEX "parked_questions_state_createdAt_idx" ON "parked_questions"("state", "createdAt");

-- CreateIndex
CREATE INDEX "parked_questions_conversationId_state_idx" ON "parked_questions"("conversationId", "state");

-- CreateIndex
CREATE INDEX "parked_questions_botTurnId_idx" ON "parked_questions"("botTurnId");

-- AddForeignKey
ALTER TABLE "parked_questions" ADD CONSTRAINT "parked_questions_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parked_questions" ADD CONSTRAINT "parked_questions_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parked_questions" ADD CONSTRAINT "parked_questions_bookingRequestId_fkey" FOREIGN KEY ("bookingRequestId") REFERENCES "booking_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parked_questions" ADD CONSTRAINT "parked_questions_botTurnId_fkey" FOREIGN KEY ("botTurnId") REFERENCES "bot_turns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parked_questions" ADD CONSTRAINT "parked_questions_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parked_questions" ADD CONSTRAINT "parked_questions_answerMessageId_fkey" FOREIGN KEY ("answerMessageId") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parked_questions" ADD CONSTRAINT "parked_questions_answeredById_fkey" FOREIGN KEY ("answeredById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- BC-087: at most one open question per topic in a conversation; a second ask raises its count instead.
CREATE UNIQUE INDEX "parked_questions_one_open_per_topic" ON "parked_questions"("conversationId", "topicKey")
  WHERE "state" IN ('open', 'reminded', 'escalated');

-- An answered question has its time and its answer (the text or the staff message).
ALTER TABLE "parked_questions" ADD CONSTRAINT "parked_questions_answered_has_answer" CHECK (
  "state" <> 'answered' OR ("answeredAt" IS NOT NULL AND COALESCE("answerText", "answerMessageId") IS NOT NULL)
);
ALTER TABLE "parked_questions" ADD CONSTRAINT "parked_questions_ask_count_positive" CHECK ("askCount" >= 1);

-- The reminder comes before the escalation.
ALTER TABLE "settings" ADD CONSTRAINT "settings_parked_question_hours" CHECK (
  "parkedQuestionReminderHours" >= 1 AND "parkedQuestionEscalateHours" > "parkedQuestionReminderHours"
);

CREATE TRIGGER "parked_questions_change_log" AFTER INSERT OR UPDATE OR DELETE ON "parked_questions" FOR EACH ROW EXECUTE FUNCTION log_change('parked_question');
