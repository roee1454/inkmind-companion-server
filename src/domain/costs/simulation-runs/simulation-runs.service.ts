import { Injectable, Logger } from '@nestjs/common';
import type { SimulationRun } from '../../../generated/prisma/client.js';
import { payingWith, type ModelPayer } from '../../../integrations/anthropic/model-payer.client.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { isUniqueViolation } from '../../../platform/prisma/prisma-errors.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { isSimulatedPhone } from '../../whatsapp/simulated-phone.rules.js';
import { WhatsAppConfig } from '../../whatsapp/whatsapp-config.service.js';
import { toMicroUsd, toUsd, type SimulationRunReport } from './simulation-runs.rules.js';

/** What came of work that a run pays for; `over` means the run ended before the work or in the middle of it. */
export type Paid<T> = { over: false; value: T } | { over: true };

/**
 * The hard ceiling and the stop of live tests (BC-091). A simulated customer is answered only while a run is open, and
 * each model call is paid from its budget before it is made. A real customer never touches a run.
 */
@Injectable()
export class SimulationRuns {
  private readonly logger = new Logger(SimulationRuns.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsapp: WhatsAppConfig,
  ) {}

  async start(budgetUsd: number, staffId: string | null): Promise<SimulationRunReport> {
    try {
      const run = await this.prisma.simulationRun.create({ data: { budgetMicroUsd: toMicroUsd(budgetUsd), startedById: staffId } });
      this.logger.log(`simulation run=${run.id} started budget=$${budgetUsd} staff=${staffId ?? 'token'}`);
      return toReport(run);
    } catch (error) {
      if (isUniqueViolation(error)) throw domainError('simulation_run_open');
      throw error;
    }
  }

  /** Stops the open run, if there is one; the last run as it stands. */
  async stop(): Promise<SimulationRunReport | null> {
    await this.end('stopped');
    return this.latest();
  }

  async latest(): Promise<SimulationRunReport | null> {
    const run = await this.prisma.simulationRun.findFirst({ orderBy: { startedAt: 'desc' } });
    return run && toReport(run);
  }

  /** Before anything that makes the bot answer a simulated customer: whoever tests hears that the run is over. */
  async requireOpen(): Promise<void> {
    if (!(await this.open())) throw domainError('simulation_run_required');
  }

  /**
   * Does `work`, which may call the model to answer the customer with this phone. A simulated customer's calls are paid
   * by the open run; with none, the work is not started.
   */
  async pay<T>(phone: string, work: () => Promise<T>): Promise<Paid<T>> {
    if (!this.whatsapp.simulationEnabled() || !isSimulatedPhone(phone)) return { over: false, value: await payingWith(null, work) };
    const run = await this.open();
    if (!run) return { over: true };
    let refused = false;
    const payer: ModelPayer = {
      reserve: async (usd) => {
        const paid = await this.reserve(run, toMicroUsd(usd));
        refused ||= !paid;
        return paid;
      },
      settle: async (reservedUsd, usd) => {
        await this.prisma.simulationRun.update({ where: { id: run.id }, data: { spentMicroUsd: { increment: toMicroUsd(usd) - toMicroUsd(reservedUsd) } } });
      },
    };
    const value = await payingWith(payer, work);
    // A refused call reads as "not understood", and the bot would hand over and say so: after a stop it says nothing.
    return refused || !(await this.open(run.id)) ? { over: true } : { over: false, value };
  }

  /** One conditional update, so calls made at the same moment cannot pass the budget together. */
  private async reserve(run: SimulationRun, micro: number): Promise<boolean> {
    const { count } = await this.prisma.simulationRun.updateMany({
      where: { id: run.id, state: 'open', spentMicroUsd: { lte: run.budgetMicroUsd - micro } },
      data: { spentMicroUsd: { increment: micro } },
    });
    if (!count) await this.end('spent', run.id);
    return count > 0;
  }

  private open(id?: string): Promise<SimulationRun | null> {
    return this.prisma.simulationRun.findFirst({ where: { state: 'open', ...(id ? { id } : {}) } });
  }

  private async end(state: 'spent' | 'stopped', id?: string): Promise<void> {
    const { count } = await this.prisma.simulationRun.updateMany({ where: { state: 'open', ...(id ? { id } : {}) }, data: { state, endedAt: new Date() } });
    if (count) this.logger.warn(`simulation run ${state}`);
  }
}

function toReport(run: SimulationRun): SimulationRunReport {
  return {
    id: run.id,
    state: run.state,
    budgetUsd: toUsd(run.budgetMicroUsd),
    spentUsd: toUsd(run.spentMicroUsd),
    startedAt: run.startedAt.toISOString(),
    endedAt: run.endedAt?.toISOString() ?? null,
  };
}
