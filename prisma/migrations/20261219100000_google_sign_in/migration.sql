-- AlterTable
ALTER TABLE "staff" ADD COLUMN     "googleSub" TEXT;

-- CreateTable
CREATE TABLE "auth_handoffs" (
    "id" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "codeChallenge" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "consumedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_handoffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auth_handoffs_codeHash_key" ON "auth_handoffs"("codeHash");

-- CreateIndex
CREATE INDEX "auth_handoffs_createdAt_idx" ON "auth_handoffs"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "staff_googleSub_key" ON "staff"("googleSub");

-- AddForeignKey
ALTER TABLE "auth_handoffs" ADD CONSTRAINT "auth_handoffs_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

