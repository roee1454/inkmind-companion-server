-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('owner', 'admin', 'staff');

-- CreateEnum
CREATE TYPE "ConversationState" AS ENUM ('NEW', 'WANTS_TO_BOOK', 'COLLECTING_INFO', 'WAITLIST', 'AWAIT_PRICE_OFFER', 'AWAIT_HEALTH_NOTICE', 'AWAIT_PAYMENT', 'AWAIT_FINAL_CONFIRMATION', 'AWAITING_APPOINTMENT', 'PROJECT_IN_PROGRESS', 'AWAIT_NPS_SCORE', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ConversationStatus" AS ENUM ('bot_active', 'escalated', 'staff_handling', 'closed');

-- CreateEnum
CREATE TYPE "BotTurnPhase" AS ENUM ('cooldown', 'typing');

-- CreateEnum
CREATE TYPE "SenderType" AS ENUM ('customer', 'ai_bot', 'staff');

-- CreateEnum
CREATE TYPE "MessageDirection" AS ENUM ('inbound', 'outbound');

-- CreateEnum
CREATE TYPE "MessageType" AS ENUM ('text', 'image', 'audio', 'document', 'template', 'interactive', 'video', 'location', 'sticker', 'contacts', 'reaction');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('sent', 'delivered', 'read', 'failed');

-- CreateEnum
CREATE TYPE "MediaCategory" AS ENUM ('inspiration', 'verification');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('pending', 'confirmed', 'cancelled', 'completed', 'no_show');

-- CreateEnum
CREATE TYPE "AppointmentType" AS ENUM ('tattoo', 'sketch');

-- CreateEnum
CREATE TYPE "AppointmentKind" AS ENUM ('consultation', 'session', 'touch_up');

-- CreateEnum
CREATE TYPE "AppointmentSource" AS ENUM ('ai_bot', 'staff_manual');

-- CreateEnum
CREATE TYPE "GoogleSyncStatus" AS ENUM ('synced', 'pending', 'push_failed');

-- CreateEnum
CREATE TYPE "CancelledBy" AS ENUM ('customer', 'studio', 'system');

-- CreateEnum
CREATE TYPE "ProjectStage" AS ENUM ('inquiry', 'consultation_scheduled', 'consultation_done', 'quoted', 'booked', 'in_progress', 'completed', 'lost');

-- CreateEnum
CREATE TYPE "LostReason" AS ENUM ('price', 'no_response', 'chose_other_studio', 'customer_cancelled', 'no_show', 'other');

-- CreateEnum
CREATE TYPE "PaymentKind" AS ENUM ('deposit', 'payment', 'refund');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('bit', 'paybox', 'cash', 'credit_card', 'bank_transfer', 'other');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('pending_verification', 'verified', 'rejected', 'voided');

-- CreateEnum
CREATE TYPE "WaitlistStatus" AS ENUM ('watching', 'offered', 'customer_accepted', 'customer_declined', 'booked', 'cancelled', 'expired');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('info', 'warning', 'error', 'success');

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('system', 'whatsapp_message');

-- CreateEnum
CREATE TYPE "StateEntity" AS ENUM ('appointments', 'projects', 'conversations', 'payments');

-- CreateEnum
CREATE TYPE "TransitionOutcome" AS ENUM ('APPLIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "OutboxKind" AS ENUM ('gcal_delete_event');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('pending', 'done', 'failed');

-- CreateEnum
CREATE TYPE "McpChannel" AS ENUM ('web', 'whatsapp');

-- CreateEnum
CREATE TYPE "McpRole" AS ENUM ('owner', 'assistant');

-- CreateEnum
CREATE TYPE "McpActionStatus" AS ENUM ('pending', 'editing', 'executing', 'done', 'cancelled');

-- CreateEnum
CREATE TYPE "WhatsappErrorSource" AS ENUM ('webhook_signature', 'webhook_processing', 'test_connection');

-- CreateEnum
CREATE TYPE "ClosureSource" AS ENUM ('manual', 'hebcal');

-- CreateEnum
CREATE TYPE "BotScheduleMode" AS ENUM ('always_on', 'custom_hours');

-- CreateEnum
CREATE TYPE "TouchUpPolicy" AS ENUM ('free_within_days', 'charged');

-- CreateEnum
CREATE TYPE "DepositApplication" AS ENUM ('first_session', 'last_session');

-- CreateEnum
CREATE TYPE "DepositPerSession" AS ENUM ('required', 'not_required');

-- CreateEnum
CREATE TYPE "PostProjectFeedback" AS ENUM ('review_links', 'nps_then_review');

-- CreateEnum
CREATE TYPE "PushPlatform" AS ENUM ('web_push', 'apns', 'fcm');

-- CreateTable
CREATE TABLE "staff" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "passwordHash" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "avatarKey" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "portfolioUrl" TEXT,
    "bio" TEXT,
    "workHours" JSONB,
    "inviteTokenHash" TEXT,
    "inviteTokenExpiresAt" TIMESTAMPTZ,
    "inviteAcceptedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "revokedAt" TIMESTAMPTZ,
    "userAgent" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "usedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "google_credentials" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "googleCalendarId" TEXT,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "tokenExpiresAt" TIMESTAMPTZ,
    "scope" TEXT,
    "googleAccountEmail" TEXT,
    "googleAccountPicture" TEXT,
    "connectedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "google_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_tokens" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "platform" "PushPlatform" NOT NULL,
    "token" TEXT NOT NULL,
    "p256dh" TEXT,
    "authKey" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "phone" TEXT NOT NULL,
    "whatsappChatId" TEXT,
    "email" TEXT,
    "source" TEXT,
    "isVip" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "healthDeclarationSigned" BOOLEAN NOT NULL DEFAULT false,
    "healthDeclarationDate" TIMESTAMPTZ,
    "healthDeclarationUrl" TEXT,
    "healthDeclarationAnswers" JSONB,
    "allergies" TEXT,
    "medicalNotes" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "assignedStaffId" TEXT,
    "status" "ConversationStatus" NOT NULL DEFAULT 'bot_active',
    "state" "ConversationState" NOT NULL DEFAULT 'NEW',
    "tattooInfo" JSONB,
    "isStaffCalled" BOOLEAN NOT NULL DEFAULT false,
    "staffCallReason" TEXT,
    "lastMessageAt" TIMESTAMPTZ,
    "whatsappWindowExpiresAt" TIMESTAMPTZ,
    "lastProcessedMessageId" TEXT,
    "bookingSessionStartedAt" TIMESTAMPTZ,
    "botTurnPhase" "BotTurnPhase",
    "activeProjectId" TEXT,
    "lastMessagePreview" TEXT,
    "lastMessageSender" "SenderType",
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "whatsappMessageId" TEXT NOT NULL,
    "direction" "MessageDirection" NOT NULL,
    "senderType" "SenderType" NOT NULL,
    "senderStaffId" TEXT,
    "type" "MessageType" NOT NULL,
    "body" TEXT,
    "mediaKey" TEXT,
    "status" "MessageStatus",
    "timestamp" TIMESTAMPTZ NOT NULL,
    "replyToWamid" TEXT,
    "errorDetail" TEXT,
    "seen" BOOLEAN NOT NULL DEFAULT false,
    "mediaCategory" "MediaCategory",
    "appointmentId" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "title" TEXT,
    "description" TEXT,
    "primaryStaffId" TEXT,
    "stage" "ProjectStage" NOT NULL DEFAULT 'inquiry',
    "stageChangedAt" TIMESTAMPTZ,
    "lostReason" "LostReason",
    "lostNote" TEXT,
    "lostAt" TIMESTAMPTZ,
    "completedAt" TIMESTAMPTZ,
    "quoteMin" INTEGER,
    "quoteMax" INTEGER,
    "quoteSentAt" TIMESTAMPTZ,
    "estimatedSessions" INTEGER,
    "npsScore" INTEGER,
    "lifecycleSent" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "staffId" TEXT,
    "projectId" TEXT,
    "startTime" TIMESTAMPTZ NOT NULL,
    "durationMinutes" INTEGER,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'pending',
    "type" "AppointmentType" NOT NULL DEFAULT 'tattoo',
    "kind" "AppointmentKind",
    "source" "AppointmentSource",
    "slotConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "isException" BOOLEAN NOT NULL DEFAULT false,
    "customerNameOverride" TEXT,
    "customerPhoneOverride" TEXT,
    "tattooDescription" TEXT,
    "notes" TEXT,
    "referenceImages" JSONB,
    "priceMin" INTEGER,
    "priceMax" INTEGER,
    "finalPrice" INTEGER,
    "chargeWaived" BOOLEAN NOT NULL DEFAULT false,
    "depositAmount" INTEGER,
    "paymentReceiptUrl" TEXT,
    "googleEventId" TEXT,
    "googleSyncStatus" "GoogleSyncStatus",
    "reminder24hSentAt" TIMESTAMPTZ,
    "npsSentAt" TIMESTAMPTZ,
    "npsScore" INTEGER,
    "lifecycleSent" JSONB,
    "healthDeclarationSigned" BOOLEAN NOT NULL DEFAULT false,
    "healthDeclarationDate" TIMESTAMPTZ,
    "healthDeclarationUrl" TEXT,
    "healthDeclarationAnswers" JSONB,
    "statusChangedAt" TIMESTAMPTZ,
    "confirmedAt" TIMESTAMPTZ,
    "completedAt" TIMESTAMPTZ,
    "cancelledAt" TIMESTAMPTZ,
    "cancelledBy" "CancelledBy",
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "kind" "PaymentKind" NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" "PaymentStatus" NOT NULL,
    "receivedAt" TIMESTAMPTZ,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMPTZ,
    "receiptUrl" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waitlist_entries" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "currentAppointmentId" TEXT,
    "preferredStaffId" TEXT,
    "notBefore" TIMESTAMPTZ,
    "status" "WaitlistStatus" NOT NULL DEFAULT 'watching',
    "offeredAppointmentId" TEXT,
    "source" "AppointmentSource" NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "state_transitions" (
    "id" TEXT NOT NULL,
    "entity" "StateEntity" NOT NULL,
    "entityId" TEXT NOT NULL,
    "from" TEXT,
    "to" TEXT NOT NULL,
    "outcome" "TransitionOutcome" NOT NULL DEFAULT 'APPLIED',
    "actor" TEXT,
    "reason" TEXT,
    "meta" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "state_transitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "id" TEXT NOT NULL,
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "studioName" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "onboardingCompleted" BOOLEAN NOT NULL DEFAULT false,
    "setupChecklist" JSONB,
    "logoKey" TEXT,
    "aiEnabled" BOOLEAN NOT NULL DEFAULT true,
    "aiModel" TEXT,
    "aiTemperature" DOUBLE PRECISION,
    "aiMaxTokens" INTEGER,
    "aiSystemInstructions" TEXT,
    "botScheduleMode" "BotScheduleMode" NOT NULL DEFAULT 'always_on',
    "botActiveHours" JSONB,
    "paymentInstructions" TEXT,
    "depositRequired" BOOLEAN NOT NULL DEFAULT false,
    "depositAmount" INTEGER,
    "depositApplication" "DepositApplication",
    "depositPerSession" "DepositPerSession",
    "cancellationCutoffHours" INTEGER,
    "healthDeclarationFormUrl" TEXT,
    "healthDeclarationValidityMonths" INTEGER,
    "touchUpPolicy" "TouchUpPolicy",
    "touchUpFreeDays" INTEGER,
    "healingPeriodDays" INTEGER,
    "consultationFollowupDays" INTEGER,
    "consultationLostAfterDays" INTEGER,
    "inquiryLostAfterDays" INTEGER,
    "dormantAfterMonths" INTEGER,
    "postProjectFeedback" "PostProjectFeedback",
    "googleReviewLink" TEXT,
    "easyReviewLink" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_closures" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "reason" TEXT,
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,
    "source" "ClosureSource" NOT NULL DEFAULT 'manual',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "studio_closures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "faq" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "faq_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "kind" "NotificationKind" NOT NULL DEFAULT 'system',
    "read" BOOLEAN NOT NULL DEFAULT false,
    "link" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" TEXT NOT NULL,
    "kind" "OutboxKind" NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "availableAt" TIMESTAMPTZ NOT NULL,
    "processedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deletion_log" (
    "id" TEXT NOT NULL,
    "targetCollection" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "label" TEXT,
    "actorId" TEXT,
    "impact" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deletion_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_error_log" (
    "id" TEXT NOT NULL,
    "source" "WhatsappErrorSource" NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_error_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mcp_conversations" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "title" TEXT,
    "channel" "McpChannel" NOT NULL,
    "lastMessageAt" TIMESTAMPTZ,
    "lastReadAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "mcp_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mcp_messages" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" "McpRole" NOT NULL,
    "body" TEXT,
    "toolCalls" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mcp_actions" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "toolName" TEXT NOT NULL,
    "args" JSONB,
    "status" "McpActionStatus" NOT NULL DEFAULT 'pending',
    "diff" JSONB,
    "executedAt" TIMESTAMPTZ,
    "undoExpiresAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "mcp_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_email_key" ON "staff"("email");

-- CreateIndex
CREATE UNIQUE INDEX "staff_inviteTokenHash_key" ON "staff"("inviteTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_tokenHash_key" ON "refresh_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "refresh_tokens_staffId_idx" ON "refresh_tokens"("staffId");

-- CreateIndex
CREATE INDEX "refresh_tokens_familyId_idx" ON "refresh_tokens"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_tokenHash_key" ON "password_reset_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_staffId_idx" ON "password_reset_tokens"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "google_credentials_staffId_key" ON "google_credentials"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "device_tokens_token_key" ON "device_tokens"("token");

-- CreateIndex
CREATE INDEX "device_tokens_staffId_idx" ON "device_tokens"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "customers_phone_key" ON "customers"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_customerId_key" ON "conversations"("customerId");

-- CreateIndex
CREATE INDEX "conversations_state_idx" ON "conversations"("state");

-- CreateIndex
CREATE INDEX "conversations_lastMessageAt_idx" ON "conversations"("lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "messages_whatsappMessageId_key" ON "messages"("whatsappMessageId");

-- CreateIndex
CREATE INDEX "messages_conversationId_timestamp_idx" ON "messages"("conversationId", "timestamp");

-- CreateIndex
CREATE INDEX "messages_seen_idx" ON "messages"("seen");

-- CreateIndex
CREATE INDEX "projects_customerId_idx" ON "projects"("customerId");

-- CreateIndex
CREATE INDEX "projects_stage_idx" ON "projects"("stage");

-- CreateIndex
CREATE INDEX "projects_customerId_stage_idx" ON "projects"("customerId", "stage");

-- CreateIndex
CREATE INDEX "appointments_startTime_idx" ON "appointments"("startTime");

-- CreateIndex
CREATE INDEX "appointments_customerId_idx" ON "appointments"("customerId");

-- CreateIndex
CREATE INDEX "appointments_projectId_idx" ON "appointments"("projectId");

-- CreateIndex
CREATE INDEX "appointments_staffId_startTime_idx" ON "appointments"("staffId", "startTime");

-- CreateIndex
CREATE INDEX "appointments_status_startTime_idx" ON "appointments"("status", "startTime");

-- CreateIndex
CREATE INDEX "payments_projectId_idx" ON "payments"("projectId");

-- CreateIndex
CREATE INDEX "payments_appointmentId_idx" ON "payments"("appointmentId");

-- CreateIndex
CREATE INDEX "waitlist_entries_status_idx" ON "waitlist_entries"("status");

-- CreateIndex
CREATE INDEX "state_transitions_entity_entityId_createdAt_idx" ON "state_transitions"("entity", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "state_transitions_createdAt_idx" ON "state_transitions"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "settings_singleton_key" ON "settings"("singleton");

-- CreateIndex
CREATE INDEX "studio_closures_date_idx" ON "studio_closures"("date");

-- CreateIndex
CREATE INDEX "notifications_read_createdAt_idx" ON "notifications"("read", "createdAt");

-- CreateIndex
CREATE INDEX "outbox_events_status_availableAt_idx" ON "outbox_events"("status", "availableAt");

-- CreateIndex
CREATE INDEX "deletion_log_targetCollection_targetId_idx" ON "deletion_log"("targetCollection", "targetId");

-- CreateIndex
CREATE INDEX "whatsapp_error_log_createdAt_idx" ON "whatsapp_error_log"("createdAt");

-- CreateIndex
CREATE INDEX "mcp_conversations_staffId_lastMessageAt_idx" ON "mcp_conversations"("staffId", "lastMessageAt");

-- CreateIndex
CREATE INDEX "mcp_messages_conversationId_createdAt_idx" ON "mcp_messages"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "mcp_actions_conversationId_status_idx" ON "mcp_actions"("conversationId", "status");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "google_credentials" ADD CONSTRAINT "google_credentials_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_assignedStaffId_fkey" FOREIGN KEY ("assignedStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_activeProjectId_fkey" FOREIGN KEY ("activeProjectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_senderStaffId_fkey" FOREIGN KEY ("senderStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_primaryStaffId_fkey" FOREIGN KEY ("primaryStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_currentAppointmentId_fkey" FOREIGN KEY ("currentAppointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_offeredAppointmentId_fkey" FOREIGN KEY ("offeredAppointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_preferredStaffId_fkey" FOREIGN KEY ("preferredStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deletion_log" ADD CONSTRAINT "deletion_log_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mcp_conversations" ADD CONSTRAINT "mcp_conversations_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mcp_messages" ADD CONSTRAINT "mcp_messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "mcp_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mcp_actions" ADD CONSTRAINT "mcp_actions_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "mcp_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mcp_actions" ADD CONSTRAINT "mcp_actions_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "mcp_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
