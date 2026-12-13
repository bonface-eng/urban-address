/**
 * Central permission helper — ONE place that decides who can do what.
 *
 * - ADMIN, SUPER_ADMIN and MANAGER return true for every action (manager
 *   has full admin parity), EXCEPT target-based staff protections enforced
 *   by canModifyStaff (a manager may not touch ADMIN accounts).
 * - A suspended/deactivated/deleted account returns false for everything.
 * - All other roles only ever return true for the narrow operational
 *   actions their existing baseline routes already imply. This helper
 *   never widens any other role.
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
  status?: string | null;
  disabled?: boolean;
}

export interface StaffRef {
  id?: string | null;
  uid?: string | null;
  role?: string | null;
  isSuperAdmin?: boolean;
  status?: string | null;
  disabled?: boolean;
}

const BLOCKED_STATUSES = ['suspended', 'deactivated', 'deleted'];

function isBlockedRef(ref: StaffRef | PermissionContext | null | undefined): boolean {
  if (!ref || typeof ref !== 'object') return false;
  return ref.disabled === true || BLOCKED_STATUSES.includes(String(ref.status || '').toLowerCase());
}

function isAdminClassRef(ref: StaffRef | null | undefined): boolean {
  if (!ref) return false;
  return ref.isSuperAdmin === true || ['ADMIN', 'SUPER_ADMIN'].includes(normalizeRole(ref.role));
}

function sameStaff(a: StaffRef, b: StaffRef): boolean {
  const ai = String(a.id || a.uid || '');
  const bi = String(b.id || b.uid || '');
  return ai !== '' && ai === bi;
}

/**
 * Target-level staff protection (the ONE deliberate manager restriction):
 * a manager may manage staff generally, but never an ADMIN/SUPER_ADMIN
 * account, never promote anyone (incl. themselves) to admin, and never
 * change their own role. Self suspend/delete is blocked for every role.
 * Server actions enforce this again from the database role.
 */
export function canModifyStaff(
  actor: StaffRef | null | undefined,
  target: StaffRef | null | undefined,
  opts?: { action?: 'edit' | 'suspend' | 'delete'; newRole?: string | null },
): boolean {
  if (!actor || !target || isBlockedRef(actor)) return false;
  const admin = isFullAdminRole(actor.role, actor.isSuperAdmin);
  const manager = normalizeRole(actor.role) === 'MANAGER';
  if (!admin && !manager) return false;

  const self = sameStaff(actor, target);
  if (self && (opts?.action === 'delete' || opts?.action === 'suspend')) return false;
  if (self && opts?.newRole && normalizeRole(opts.newRole) !== normalizeRole(actor.role)) return false;
  if (manager && isAdminClassRef(target)) return false;
  if (manager && opts?.newRole && ['ADMIN', 'SUPER_ADMIN'].includes(normalizeRole(opts.newRole))) return false;
  return true;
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
  const isContext = typeof roleOrContext === 'object' && roleOrContext != null;
  const role = isContext ? normalizeRole(roleOrContext.role) : normalizeRole(roleOrContext);
  const isSuperAdmin = isContext ? Boolean(roleOrContext.isSuperAdmin) : false;

  if (isContext && isBlockedRef(roleOrContext)) return false;

  // Full parity: ADMIN, SUPER_ADMIN and MANAGER pass every action.
  // (Target-level staff protections live in canModifyStaff, enforced
  // server-side in the staff actions.)
  if (isFullAdminRole(role, isSuperAdmin) || role === 'MANAGER') return true;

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
