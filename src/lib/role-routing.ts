export interface RoleRoutingInput {
  role?: string | null;
  email?: string | null;
  isSuperAdmin?: boolean;
  assignedUnits?: string[] | null;
}

/**
 * Resolves the primary work dashboard route immediately after sign-in.
 *
 * - ADMIN (including root/super admins) -> /dashboard (Executive Admin overview; full access to /admin & all modules)
 * - MANAGER, SUPERVISOR, CASHIER -> /dashboard (POS & Staff operations dashboard)
 * - STOREKEEPER -> /inventory (Inventory & Store dashboard)
 * - ATTENDANT -> /carwash (Carwash service queue & jobs dashboard)
 * - KITCHEN -> /kds (Kitchen display board)
 * - CLIENT (or unauthenticated/unknown) -> / (Customer storefront)
 */
export function getRoleHomeRoute({
  role,
  isSuperAdmin = false,
}: RoleRoutingInput): string {
  const upperRole = String(role || '').trim().toUpperCase();

  if (isSuperAdmin || upperRole === 'SUPER_ADMIN' || upperRole === 'ADMIN') {
    return '/dashboard';
  }

  switch (upperRole) {
    case 'KITCHEN':
      return '/kds';
    case 'STOREKEEPER':
      return '/inventory';
    case 'ATTENDANT':
      return '/carwash';
    case 'CASHIER':
    case 'MANAGER':
    case 'SUPERVISOR':
      return '/dashboard';
    default:
      return '/';
  }
}

/**
 * Role-inherent baseline routes that a signed-in staff member is always allowed
 * to access without waiting on or being blocked by dynamic permission maps.
 */
export function getRoleBaselinePaths(
  role?: string | null,
  isSuperAdmin = false,
  assignedUnits: string[] = [],
): string[] {
  if (isSuperAdmin) return ['*'];
  const upperRole = String(role || '').trim().toUpperCase();

  switch (upperRole) {
    case 'ADMIN':
      // Full control: ADMIN sees every section across all units (see
      // lib/permissions.ts). Server-side endpoints still verify the role
      // from the database on every request.
      return ['*'];
    case 'MANAGER':
      // Manager has full admin parity across all units/sections (target-level
      // admin protections are enforced server-side; see lib/permissions.ts).
      return ['*'];
    case 'SUPERVISOR':
      return [
        '/dashboard',
        '/settings',
        '/lounge',
        '/store',
        '/carwash/pos',
        '/carwash',
        '/inventory',
        '/sales-history',
        '/customers',
        '/finance',
        '/reports',
        '/employees',
        '/suppliers',
        '/attendants',
        '/kds',
      ];
    case 'CASHIER':
      return [
        '/dashboard', '/settings', '/sales-history', '/customers',
        ...(assignedUnits.includes('LOUNGE') ? ['/lounge'] : []),
        ...(assignedUnits.includes('STORE') ? ['/store'] : []),
        ...(assignedUnits.includes('CARWASH') ? ['/carwash/pos'] : []),
      ];
    case 'STOREKEEPER':
      return ['/inventory', '/suppliers', '/dashboard', '/settings', ...(assignedUnits.includes('STORE') ? ['/store'] : [])];
    case 'ATTENDANT':
      return ['/dashboard', '/settings', '/attendants', '/carwash', ...(assignedUnits.includes('CARWASH') ? [] : ['/carwash'])];
    case 'KITCHEN':
      return ['/kds', '/settings'];
    default:
      return [];
  }
}

/** Restrict operational unit pages to the role families designed to use them. */
export function canRoleAccessUnitPath(
  role: string | null | undefined,
  path: string,
  assignedUnits: string[] = [],
): boolean {
  const upperRole = String(role || '').trim().toUpperCase();
  // ADMIN and SUPER_ADMIN have unrestricted access to all paths.
  if (upperRole === 'ADMIN' || upperRole === 'SUPER_ADMIN') return true;
  const unitForPath: Record<string, string> = {
    '/lounge': 'LOUNGE', '/store': 'STORE', '/carwash/pos': 'CARWASH',
    '/carwash': 'CARWASH', '/attendants': 'CARWASH', '/kds': 'LOUNGE',
  };
  const requiredUnit = unitForPath[path];
  if (!requiredUnit || !assignedUnits.includes(requiredUnit)) return false;
  const allowedRoles: Record<string, string[]> = {
    '/lounge': ['CASHIER', 'MANAGER', 'SUPERVISOR', 'ADMIN'],
    '/store': ['CASHIER', 'STOREKEEPER', 'MANAGER', 'SUPERVISOR', 'ADMIN'],
    '/carwash/pos': ['CASHIER', 'MANAGER', 'SUPERVISOR', 'ADMIN'],
    '/carwash': ['ATTENDANT', 'CASHIER', 'MANAGER', 'SUPERVISOR', 'ADMIN'],
    // CASHIER_CARWASH (CASHIER assigned to CARWASH) needs attendant commissions.
    '/attendants': ['ATTENDANT', 'CASHIER', 'MANAGER', 'SUPERVISOR', 'ADMIN'],
    '/kds': ['KITCHEN', 'MANAGER', 'SUPERVISOR', 'ADMIN'],
  };
  return allowedRoles[path]?.includes(upperRole) ?? false;
}

/**
 * Sweeps obsolete browser storage keys from previous terminal security / PIN
 * gates so existing workstation browsers can never resurrect old overlays.
 */
export function clearObsoleteTerminalStorage(): void {
  if (typeof window === 'undefined') return;

  const sweep = (storage: Storage) => {
    const keys = Object.keys(storage);
    for (const key of keys) {
      const lower = key.toLowerCase();
      const isObsoletePrefix =
        lower.startsWith('uax_pin_') ||
        lower.startsWith('uax_legacy_') ||
        lower.startsWith('terminal_security_') ||
        lower.startsWith('terminal-security-') ||
        lower.startsWith('uax_admin_');
      const isObsoletePinGateKey =
        lower.includes('pin') &&
        (lower.includes('migrat') ||
          lower.includes('legacy') ||
          lower.includes('disclaim') ||
          lower.includes('upgrade') ||
          lower.includes('version') ||
          lower.includes('reset') ||
          lower.includes('require'));
      const isObsoleteAdminGateKey =
        (lower.includes('admin') || lower.startsWith('uax_')) &&
        (lower.includes('otp') ||
          lower.includes('verif') ||
          lower.includes('daily') ||
          lower.includes('claim') ||
          lower.includes('guard'));

      if (isObsoletePrefix || isObsoletePinGateKey || isObsoleteAdminGateKey) {
        try {
          storage.removeItem(key);
        } catch {
          // Ignore storage quota / security errors in restricted contexts
        }
      }
    }
  };

  try {
    sweep(window.localStorage);
  } catch {
    // Ignore unavailable localStorage
  }
  try {
    sweep(window.sessionStorage);
  } catch {
    // Ignore unavailable sessionStorage
  }
}
