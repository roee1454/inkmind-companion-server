import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import type { Project } from '../../generated/prisma/client.js';

/** Owners and admins manage every project; an artist manages their own and unassigned ones. */
export const canManageProject = (
  actor: Pick<AuthUser, 'id' | 'role'>,
  project: Pick<Project, 'primaryStaffId'>,
): boolean =>
  isAdminRole(actor.role) ||
  !project.primaryStaffId ||
  project.primaryStaffId === actor.id;
