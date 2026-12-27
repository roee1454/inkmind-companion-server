-- BC-196: what the bot's language models cost is counted after every call, instead of read from Anthropic's cost report.
CREATE TABLE "model_usage" (
    "day" DATE NOT NULL,
    "model" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheReadTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheWriteTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "model_usage_pkey" PRIMARY KEY ("day","model")
);

-- What the cost report gave until now becomes the history of the new table. It says the price only: no calls, no tokens.
INSERT INTO "model_usage" ("day", "model", "costMicroUsd")
SELECT (s."month" || '-' || lpad(l->>'day', 2, '0'))::date,
       COALESCE(l->>'model', 'claude'),
       round(sum((l->>'amount')::numeric) * 1000000)::integer
FROM "cost_snapshots" s, jsonb_array_elements(s."lines") l
WHERE s."provider" = 'claude'
GROUP BY 1, 2;
DELETE FROM "cost_snapshots" WHERE "provider" = 'claude';

ALTER TYPE "CostProvider" RENAME TO "CostProvider_old";
CREATE TYPE "CostProvider" AS ENUM ('whatsapp');
ALTER TABLE "cost_snapshots" ALTER COLUMN "provider" TYPE "CostProvider" USING ("provider"::text::"CostProvider");
DROP TYPE "CostProvider_old";

ALTER TABLE "settings" RENAME COLUMN "costBudgetClaude" TO "costBudgetBot";
