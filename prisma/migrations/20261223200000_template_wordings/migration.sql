-- CreateTable
CREATE TABLE "template_wordings" (
    "id" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "variables" JSONB NOT NULL,
    "metaName" TEXT NOT NULL,
    "metaId" TEXT,
    "metaStatus" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "rejectedReason" TEXT,
    "inUse" BOOLEAN NOT NULL DEFAULT false,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "template_wordings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "template_wordings_metaName_key" ON "template_wordings"("metaName");

-- CreateIndex
CREATE INDEX "template_wordings_templateKey_language_idx" ON "template_wordings"("templateKey", "language");

-- AddForeignKey
ALTER TABLE "template_wordings" ADD CONSTRAINT "template_wordings_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- BC-101: one wording is sent for a template and language, and one at most waits for Meta's answer.
CREATE UNIQUE INDEX "template_wordings_one_in_use" ON "template_wordings"("templateKey", "language") WHERE "inUse";
CREATE UNIQUE INDEX "template_wordings_one_waiting" ON "template_wordings"("templateKey", "language") WHERE "metaStatus" IN ('PENDING', 'IN_APPEAL');

-- Only a wording Meta approved as a service (utility) message is ever sent.
ALTER TABLE "template_wordings" ADD CONSTRAINT "template_wordings_in_use_is_approved_utility" CHECK (
  NOT COALESCE("inUse", false) OR (COALESCE("metaStatus", '') = 'APPROVED' AND COALESCE("category", '') = 'UTILITY')
);

-- The apps show it, so its writes go to the live change log (BC-067).
CREATE TRIGGER "template_wordings_change_log" AFTER INSERT OR UPDATE OR DELETE ON "template_wordings" FOR EACH ROW EXECUTE FUNCTION log_change('template_wording');
