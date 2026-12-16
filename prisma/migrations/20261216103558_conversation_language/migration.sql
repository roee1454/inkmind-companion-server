-- CreateEnum
CREATE TYPE "BotLanguage" AS ENUM ('he', 'en');

-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "language" "BotLanguage" NOT NULL DEFAULT 'he';
