import type { ProjectStage } from '../../generated/prisma/enums.js';

/** Stages of a project that is over, won or lost. */
export const CLOSED_PROJECT_STAGES: ProjectStage[] = ['completed', 'lost'];

/** A project still being worked: anything but completed or lost. */
export const isOpenProject = (project: { stage: ProjectStage }): boolean =>
  !CLOSED_PROJECT_STAGES.includes(project.stage);
