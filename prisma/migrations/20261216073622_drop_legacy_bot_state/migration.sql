/*
  Warnings:

  - You are about to drop the column `bookingSessionStartedAt` on the `conversations` table. All the data in the column will be lost.
  - You are about to drop the column `lastProcessedMessageId` on the `conversations` table. All the data in the column will be lost.
  - You are about to drop the column `pendingAction` on the `conversations` table. All the data in the column will be lost.
  - You are about to drop the column `state` on the `conversations` table. All the data in the column will be lost.
  - You are about to drop the column `tattooInfo` on the `conversations` table. All the data in the column will be lost.
  - You are about to drop the column `aiEnabled` on the `settings` table. All the data in the column will be lost.
  - You are about to drop the column `aiMaxTokens` on the `settings` table. All the data in the column will be lost.
  - You are about to drop the column `aiModel` on the `settings` table. All the data in the column will be lost.
  - You are about to drop the column `aiSystemInstructions` on the `settings` table. All the data in the column will be lost.
  - You are about to drop the column `aiTemperature` on the `settings` table. All the data in the column will be lost.
  - You are about to drop the column `botEngine` on the `settings` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "conversations_state_idx";

-- AlterTable
ALTER TABLE "conversations" DROP COLUMN "bookingSessionStartedAt",
DROP COLUMN "lastProcessedMessageId",
DROP COLUMN "pendingAction",
DROP COLUMN "state",
DROP COLUMN "tattooInfo";

-- AlterTable
ALTER TABLE "settings" DROP COLUMN "aiEnabled",
DROP COLUMN "aiMaxTokens",
DROP COLUMN "aiModel",
DROP COLUMN "aiSystemInstructions",
DROP COLUMN "aiTemperature",
DROP COLUMN "botEngine";

-- DropEnum
DROP TYPE "BotEngine";

-- DropEnum
DROP TYPE "ConversationState";
