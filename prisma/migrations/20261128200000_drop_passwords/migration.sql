-- DropForeignKey
ALTER TABLE "password_reset_tokens" DROP CONSTRAINT "password_reset_tokens_staffId_fkey";

-- AlterTable
ALTER TABLE "staff" DROP COLUMN "passwordHash";

-- DropTable
DROP TABLE "password_reset_tokens";
