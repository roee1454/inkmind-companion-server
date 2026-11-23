import { SetMetadata } from '@nestjs/common';
import type { StaffRole } from '../../../generated/prisma/enums.js';

export const ROLES_KEY = 'roles';

/** Restricts a route to the listed roles. Without it, any authenticated staff member may call it. */
export const Roles = (...roles: StaffRole[]) => SetMetadata(ROLES_KEY, roles);

/** Owners and admins. */
export const AdminOnly = () => Roles('owner', 'admin');
