-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "whatsappUserId" TEXT;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "forwarded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "platformKind" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "customers_whatsappUserId_key" ON "customers"("whatsappUserId");

