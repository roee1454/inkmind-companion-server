import type { StaffRole } from '../../../generated/prisma/enums.js';

/** The authenticated staff member, attached to the request by `JwtAuthGuard`. */
export interface AuthUser {
  id: string;
  role: StaffRole;
  name: string;
  email: string;
}

export const isAdminRole = (role: StaffRole): boolean =>
  role === 'owner' || role === 'admin';
