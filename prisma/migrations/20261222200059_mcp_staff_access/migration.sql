-- CreateEnum
CREATE TYPE "McpAccess" AS ENUM ('read', 'staff');

-- AlterTable
ALTER TABLE "access_tokens" ADD COLUMN     "access" "McpAccess" NOT NULL DEFAULT 'read';

-- AlterTable
ALTER TABLE "oauth_codes" ADD COLUMN     "access" "McpAccess" NOT NULL DEFAULT 'read';
