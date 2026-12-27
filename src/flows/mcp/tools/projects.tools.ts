import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PaymentsService } from '../../../domain/payments/payments.service.js';
import { PipelineService } from '../../../domain/projects/pipeline/pipeline.service.js';
import { ProjectReadService } from '../../../domain/projects/project-read.service.js';
import { markLostSchema, openProjectsQuerySchema, updateProjectSchema } from '../../../domain/projects/projects.dto.js';
import { ProjectsService } from '../../../domain/projects/projects.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';

const projectId = z.string().min(1).describe('The project (get_pipeline, list_open_projects).');

/** Projects: the leads board, one tattoo from request to healed, and what was paid for it. */
@Injectable()
export class ProjectsTools implements McpToolSet {
  constructor(
    private readonly projects: ProjectsService,
    private readonly read: ProjectReadService,
    private readonly pipeline: PipelineService,
    private readonly payments: PaymentsService,
  ) {}

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      { name: 'get_pipeline', description: 'The leads board: every project this member may see with its stage, and the customers who never asked to book.', input: {}, effect: 'read' },
      () => this.pipeline.load(actor),
    );
    defineTool(
      server,
      actor,
      { name: 'list_open_projects', description: 'The open projects of one customer.', input: openProjectsQuerySchema.shape, effect: 'read' },
      (query) => this.read.listOpen(query),
    );
    defineTool(
      server,
      actor,
      { name: 'get_project', description: 'A project with its stage, quote, sessions and history, by id.', input: { id: z.string().min(1) }, effect: 'read' },
      ({ id }) => this.read.details(id, actor),
    );
    defineTool(
      server,
      actor,
      {
        name: 'get_project_finance',
        description: "A project's appointments, payments (deposits, payments, refunds) and balance.",
        input: { projectId: z.string().min(1) },
        effect: 'read',
      },
      ({ projectId: id }) => this.payments.finance(id),
    );
    defineTool(
      server,
      actor,
      {
        name: 'update_project',
        description: "Change a project's name, price range or number of sessions. The stage does not change, and the customer is not told.",
        input: { projectId, ...updateProjectSchema.shape },
        effect: 'write',
      },
      ({ projectId: id, ...dto }) => this.projects.update(id, dto, actor),
    );
    defineTool(
      server,
      actor,
      { name: 'complete_project', description: 'Mark a project completed by hand. Closing its last session does this too (close_session).', input: { projectId }, effect: 'write' },
      ({ projectId: id }) => this.projects.complete(id, actor),
    );
    defineTool(
      server,
      actor,
      { name: 'mark_project_lost', description: 'Mark a project lost, with the reason. reopen_project undoes it.', input: { projectId, ...markLostSchema.shape }, effect: 'write' },
      ({ projectId: id, ...dto }) => this.projects.markLost(id, dto, actor),
    );
    defineTool(
      server,
      actor,
      { name: 'reopen_project', description: 'Undo "lost" or "completed".', input: { projectId }, effect: 'write' },
      ({ projectId: id }) => this.projects.reopen(id, actor),
    );
  }
}
