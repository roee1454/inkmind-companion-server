-- CreateEnum
CREATE TYPE "BookingRequestState" AS ENUM ('choosing_kind', 'choosing_artist', 'collecting_details', 'awaiting_estimate', 'choosing_slot', 'confirming_slot', 'awaiting_staff', 'approved', 'cancelled', 'abandoned');

-- CreateEnum
CREATE TYPE "ConversationControl" AS ENUM ('bot', 'staff', 'paused', 'blocked');

-- CreateEnum
CREATE TYPE "HealthFormState" AS ENUM ('sent', 'staff_review', 'signed', 'rejected', 'void');

-- CreateEnum
CREATE TYPE "DepositState" AS ENUM ('awaiting_form', 'required', 'proof_received', 'verified', 'to_settle', 'applied', 'refunded', 'forfeited', 'credited', 'transferred', 'void');

-- CreateEnum
CREATE TYPE "BotEngine" AS ENUM ('legacy', 'machines');

-- CreateEnum
CREATE TYPE "BotLevel" AS ENUM ('off', 'supervised', 'free');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CancelledBy" ADD VALUE 'hold_expired';
ALTER TYPE "CancelledBy" ADD VALUE 'moved';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StateEntity" ADD VALUE 'booking_requests';
ALTER TYPE "StateEntity" ADD VALUE 'health_forms';
ALTER TYPE "StateEntity" ADD VALUE 'deposits';
ALTER TYPE "StateEntity" ADD VALUE 'waitlist';

-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "botLevelOverride" "BotLevel",
ADD COLUMN     "control" "ConversationControl" NOT NULL DEFAULT 'bot',
ADD COLUMN     "pausedUntil" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "depositId" TEXT;

-- AlterTable
ALTER TABLE "settings" ADD COLUMN     "bookingHorizonDays" INTEGER NOT NULL DEFAULT 90,
ADD COLUMN     "botEngine" "BotEngine" NOT NULL DEFAULT 'legacy',
ADD COLUMN     "botLevel" "BotLevel" NOT NULL DEFAULT 'supervised',
ADD COLUMN     "botTexts" JSONB NOT NULL DEFAULT '{"slotConfirmation": "רק מוודא שהבנתי נכון: {kind} עם {artist}, יום {weekday} {date} בשעה {time}. מאשר/ת?", "depositNotice": "אחרי שנאשר את המועד תתבקש מקדמה של {deposit}.", "healthFormRequest": "שריינתי לך את המועד. כדי לאשר אותו צריך למלא הצהרת בריאות קצרה: {link}", "paymentDetails": "המקדמה היא {deposit}. אפשר לשלם כך: {paymentInstructions}. אחרי התשלום שלח/י כאן צילום של האישור.", "bookingConfirmed": "התור נקבע! {kind} עם {artist}, יום {weekday} {date} בשעה {time}. נתראה!", "holdReminder": "תזכורת: המועד שלך ביום {weekday} {date} עדיין משוריין, והוא ישתחרר בעוד {hoursLeft} שעות אם לא נשלים את מה שחסר.", "holdExpired": "המועד שהיה משוריין לך ביום {weekday} {date} שוחרר, כי מה שחסר לא הושלם בזמן. אם תרצה/י, נמצא מועד חדש.", "appointmentReminder": "תזכורת: נתראה ביום {weekday} {date} בשעה {time} עם {artist}."}',
ADD COLUMN     "depositConsultation" INTEGER,
ADD COLUMN     "depositSession" INTEGER,
ADD COLUMN     "depositTouchUp" INTEGER,
ADD COLUMN     "holdHours" INTEGER NOT NULL DEFAULT 48,
ADD COLUMN     "holdReminderHours" INTEGER[] DEFAULT ARRAY[12, 20]::INTEGER[],
ADD COLUMN     "proofReviewReminderHours" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "requestAbandonHours" INTEGER NOT NULL DEFAULT 72,
ADD COLUMN     "requestNudgeHours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "staffApprovalBeforeHold" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "staffIdleReminderHours" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "waitlistExpiryDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "waitlistOfferMinutes" INTEGER NOT NULL DEFAULT 120;

-- AlterTable
ALTER TABLE "waitlist_entries" ADD COLUMN     "lapsedOffers" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "offeredSlots" TIMESTAMPTZ[] DEFAULT ARRAY[]::TIMESTAMPTZ[],
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "booking_requests" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "conversationId" TEXT,
    "state" "BookingRequestState" NOT NULL DEFAULT 'choosing_kind',
    "kind" "AppointmentKind",
    "staffId" TEXT,
    "anyArtist" BOOLEAN NOT NULL DEFAULT false,
    "details" JSONB,
    "estimate" JSONB,
    "proposedStart" TIMESTAMPTZ,
    "softHold" BOOLEAN NOT NULL DEFAULT false,
    "staffRejectionReason" TEXT,
    "appointmentId" TEXT,
    "lastCustomerAt" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "booking_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "health_forms" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "state" "HealthFormState" NOT NULL DEFAULT 'sent',
    "token" TEXT NOT NULL,
    "answers" JSONB,
    "flagged" BOOLEAN NOT NULL DEFAULT false,
    "sentAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signedAt" TIMESTAMPTZ,
    "validUntil" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "health_forms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deposits" (
    "id" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "state" "DepositState" NOT NULL,
    "amount" INTEGER NOT NULL,
    "rejections" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "deposits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "booking_requests_appointmentId_key" ON "booking_requests"("appointmentId");

-- CreateIndex
CREATE INDEX "booking_requests_customerId_state_idx" ON "booking_requests"("customerId", "state");

-- CreateIndex
CREATE INDEX "booking_requests_state_proposedStart_idx" ON "booking_requests"("state", "proposedStart");

-- CreateIndex
CREATE UNIQUE INDEX "health_forms_token_key" ON "health_forms"("token");

-- CreateIndex
CREATE INDEX "health_forms_customerId_state_idx" ON "health_forms"("customerId", "state");

-- CreateIndex
CREATE INDEX "health_forms_appointmentId_idx" ON "health_forms"("appointmentId");

-- CreateIndex
CREATE UNIQUE INDEX "deposits_appointmentId_key" ON "deposits"("appointmentId");

-- CreateIndex
CREATE INDEX "deposits_state_idx" ON "deposits"("state");

-- CreateIndex
CREATE INDEX "payments_depositId_idx" ON "payments"("depositId");

-- AddForeignKey
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_forms" ADD CONSTRAINT "health_forms_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_forms" ADD CONSTRAINT "health_forms_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_depositId_fkey" FOREIGN KEY ("depositId") REFERENCES "deposits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deposits" ADD CONSTRAINT "deposits_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One open booking request per customer.
CREATE UNIQUE INDEX "booking_requests_one_open_per_customer" ON "booking_requests"("customerId")
  WHERE "state" NOT IN ('approved', 'cancelled', 'abandoned');

ALTER TABLE "deposits" ADD CONSTRAINT "deposits_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "deposits" ADD CONSTRAINT "deposits_rejections_not_negative" CHECK ("rejections" >= 0);
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_lapsed_offers_not_negative" CHECK ("lapsedOffers" >= 0);
-- A deposit per kind is either none (NULL) or above zero.
ALTER TABLE "settings" ADD CONSTRAINT "settings_deposit_per_kind_positive" CHECK (
  COALESCE("depositConsultation", 1) > 0 AND COALESCE("depositSession", 1) > 0 AND COALESCE("depositTouchUp", 1) > 0
);
