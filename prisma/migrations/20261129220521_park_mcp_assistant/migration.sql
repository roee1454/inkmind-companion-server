/*
  Warnings:

  - You are about to drop the `mcp_actions` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `mcp_conversations` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `mcp_messages` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "mcp_actions" DROP CONSTRAINT "mcp_actions_conversationId_fkey";

-- DropForeignKey
ALTER TABLE "mcp_actions" DROP CONSTRAINT "mcp_actions_messageId_fkey";

-- DropForeignKey
ALTER TABLE "mcp_conversations" DROP CONSTRAINT "mcp_conversations_staffId_fkey";

-- DropForeignKey
ALTER TABLE "mcp_messages" DROP CONSTRAINT "mcp_messages_conversationId_fkey";

-- DropTable
DROP TABLE "mcp_actions";

-- DropTable
DROP TABLE "mcp_conversations";

-- DropTable
DROP TABLE "mcp_messages";

-- DropEnum
DROP TYPE "McpActionStatus";

-- DropEnum
DROP TYPE "McpChannel";

-- DropEnum
DROP TYPE "McpRole";
