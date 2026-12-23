-- CreateEnum
CREATE TYPE "NotificationLevel" AS ENUM ('mine', 'system', 'everything');

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "concerns" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "staff" ADD COLUMN     "notificationLevel" "NotificationLevel" NOT NULL DEFAULT 'everything',
ADD COLUMN     "notificationsEnabled" BOOLEAN NOT NULL DEFAULT true;
