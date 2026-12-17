-- CreateEnum
CREATE TYPE "CostProvider" AS ENUM ('claude', 'whatsapp');

-- AlterTable
ALTER TABLE "settings" ADD COLUMN     "costBudgetClaude" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "costBudgetWhatsapp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "costUsdRate" DECIMAL(8,4) NOT NULL DEFAULT 3.6,
ADD COLUMN     "groqPaidPlan" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "cost_snapshots" (
    "id" TEXT NOT NULL,
    "provider" "CostProvider" NOT NULL,
    "month" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "lines" JSONB NOT NULL DEFAULT '[]',
    "syncedAt" TIMESTAMPTZ,
    "attemptedAt" TIMESTAMPTZ NOT NULL,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "cost_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cost_snapshots_provider_month_key" ON "cost_snapshots"("provider", "month");
