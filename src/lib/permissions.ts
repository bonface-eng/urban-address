/**
 * Central permission helper — ONE place that decides who can do what.
 *
 * - ADMIN and SUPER_ADMIN return true for every action (full control).
 * - Non-admin roles only ever return true for the narrow operational
 *   actions their existing baseline routes already imply (mirrors
 *   role-routing.ts baselines and the seeded role_permissions). This helper
 *   never widens a non-admin role beyond current behaviour.
 * - Destructive/admin-only actions (deletes, staff management, action log)
 *   are false for every non-admin role.
 *
 * UI checks should call `can(...)`. Server endpoints must ALSO verify the
 * caller against the database (see lib/admin-auth.ts verifyAdminCaller) —
 * this helper consumes the already-verified role, never client-supplied data.
 */

export type AppAction =
  | 'inventory.view'
  | 'inventory.create'
  | 'inventory.edit'
  | 'inventory.delete'
  | 'inventory.adjustStock'
  | 'inventory.import'
  | 'inventory.transfer'
  | 'inventory.export'
  | 'services.manage'
  | 'services.delete'
  | 'suppliers.manage'
  | 'staff.manage'
  | 'staff.suspend'
  | 'staff.delete'
  | 'admin.actionLog.view'
  | 'finance.view'
  | 'reports.view'
  | 'fraud.view';

export interface PermissionContext {
  role?: string | null;
  isSuperAdmin?: boolean;
}

function normalizeRole(role: string | null | undefined): string {
  return String(role || '').trim().toUpperCase();
}

/** Full-control admin roles (ADMIN incl. root/super variant). */
export function isFullAdminRole(role: string | null | undefined, isSuperAdmin?: boolean): boolean {
  if (isSuperAdmin) return true;
  const r = normalizeRole(role);
  return r === 'ADMIN' || r === 'SUPER_ADMIN';
}

const MANAGEMENT_ROLES = ['MANAGER', 'SUPERVISOR'];

export function can(roleOrContext: string | null | undefined | PermissionContext, action: AppAction): boolean {
  const role = typeof roleOrContext === 'string' || roleOrContext == null
    ? normalizeRole(roleOrContext)
    : normalizeRole(roleOrContext.role);
  const isSuperAdmin = typeof roleOrContext === 'object' && roleOrContext != null
    ? Boolean(roleOrContext.isSuperAdmin)
    : false;

  if (isFullAdminRole(role, isSuperAdmin)) return true;

  switch (action) {
    case 'inventory.view':
      return [...MANAGEMENT_ROLES, 'STOREKEEPER'].includes(role);
    case 'inventory.create':
    case 'inventory.edit':
    case 'inventory.adjustStock':
    case 'inventory.import':
    case 'inventory.transfer':
      return [...MANAGEMENT_ROLES, 'STOREKEEPER'].includes(role);
    case 'inventory.export':
      return [...MANAGEMENT_ROLES, 'STOREKEEPER', 'CASHIER'].includes(role);
    case 'suppliers.manage':
      return [...MANAGEMENT_ROLES, 'STOREKEEPER'].includes(role);
    case 'services.manage':
      return MANAGEMENT_ROLES.includes(role);
    case 'finance.view':
    case 'reports.view':
      return MANAGEMENT_ROLES.includes(role);
    case 'fraud.view':
      return MANAGEMENT_ROLES.includes(role);
    case 'inventory.delete':
    case 'services.delete':
    case 'staff.manage':
    case 'staff.suspend':
    case 'staff.delete':
    case 'admin.actionLog.view':
      return false;
    default:
      return false;
  }
}

/** Alias matching the hasPermission naming used elsewhere in the app. */
export const hasPermission = can;
