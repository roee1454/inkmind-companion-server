-- CreateEnum
CREATE TYPE "SimulationRunState" AS ENUM ('open', 'spent', 'stopped');

-- CreateTable
CREATE TABLE "simulation_runs" (
    "id" TEXT NOT NULL,
    "state" "SimulationRunState" NOT NULL DEFAULT 'open',
    "budgetMicroUsd" INTEGER NOT NULL,
    "spentMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "startedById" TEXT,
    "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ,

    CONSTRAINT "simulation_runs_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "simulation_runs" ADD CONSTRAINT "simulation_runs_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- BC-091: one open run at a time.
CREATE UNIQUE INDEX "simulation_runs_one_open" ON "simulation_runs"("state") WHERE "state" = 'open';

-- The owner's ceiling for a round of live tests: $5, whatever the code asks for.
ALTER TABLE "simulation_runs" ADD CONSTRAINT "simulation_runs_budget" CHECK ("budgetMicroUsd" BETWEEN 1 AND 5000000);
ALTER TABLE "simulation_runs" ADD CONSTRAINT "simulation_runs_ended" CHECK (("state" = 'open') = ("endedAt" IS NULL));
