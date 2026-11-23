/*
  Warnings:

  - You are about to drop the column `npsScore` on the `appointments` table. All the data in the column will be lost.
  - You are about to drop the column `npsSentAt` on the `appointments` table. All the data in the column will be lost.
  - You are about to drop the column `reminder24hSentAt` on the `appointments` table. All the data in the column will be lost.
  - You are about to drop the column `aiMaxTokens` on the `settings` table. All the data in the column will be lost.
  - You are about to drop the column `aiModel` on the `settings` table. All the data in the column will be lost.
  - You are about to drop the column `botActiveHours` on the `settings` table. All the data in the column will be lost.
  - You are about to drop the column `botScheduleMode` on the `settings` table. All the data in the column will be lost.
  - You are about to drop the column `emailVerified` on the `staff` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "appointments" DROP COLUMN "npsScore",
DROP COLUMN "npsSentAt",
DROP COLUMN "reminder24hSentAt";

-- AlterTable
ALTER TABLE "settings" DROP COLUMN "aiMaxTokens",
DROP COLUMN "aiModel",
DROP COLUMN "botActiveHours",
DROP COLUMN "botScheduleMode";

-- AlterTable
ALTER TABLE "staff" DROP COLUMN "emailVerified";

-- DropEnum
DROP TYPE "BotScheduleMode";
