/**
 * Central feature-access registry + resolution.
 *
 * Resolution order (never widen beyond this):
 *   0. Suspended/deactivated/deleted/disabled account -> none for everything.
 *   1. ADMIN / SUPER_ADMIN / MANAGER -> manage for everything (locked;
 *      they can never be locked out by defaults or overrides).
 *   2. Per-user override (feature_access_overrides).
 *   3. Role default (feature_access_defaults, mirrored in ROLE_DEFAULTS).
 *      A CASHIER assigned to the CARWASH unit is the pseudo-role
 *      CASHIER_CARWASH for carwash features, falling back to CASHIER
 *      defaults for everything else.
 *   4. Otherwise none.
 *
 * The defaults below preserve every role's CURRENT access exactly, plus
 * the deliberate car-wash-cashier additions (queue / attendant performance /
 * commissions / payouts / rates manage, services view). They are mirrored
 * as seed rows by the feature-access migration; this in-code copy is the
 * fallback used until that migration is applied.
 */

export type AccessLevel = 'none' | 'view' | 'manage';

export interface FeatureDef {
  key: string;
  label: string;
  description: string;
  section: string;
  route?: string;
}

export const FEATURES: FeatureDef[] = [
  { key: 'dashboard', label: 'Dashboard', description: 'Main dashboard overview', section: 'Overview', route: '/dashboard' },
  { key: 'settings', label: 'Profile & Settings', description: 'Own profile and account settings', section: 'Overview', route: '/settings' },
  { key: 'inventory', label: 'Inventory', description: 'Stock lists, create/edit and adjustments', section: 'Inventory & Service', route: '/inventory' },
  { key: 'inventory.cost_prices', label: 'Inventory cost prices', description: 'See cost prices and cost totals', section: 'Inventory & Service', route: '/inventory' },
  { key: 'inventory.delete', label: 'Delete products', description: 'Permanently delete inventory products', section: 'Inventory & Service', route: '/inventory' },
  { key: 'services', label: 'Services (Inventory tab)', description: 'Services tab inside Inventory', section: 'Inventory & Service', route: '/inventory' },
  { key: 'suppliers', label: 'Suppliers', description: 'Supplier registry', section: 'Inventory & Service', route: '/suppliers' },
  { key: 'pos', label: 'POS (Lounge / Store / Carwash)', description: 'Point-of-sale terminals for assigned units', section: 'Operations' },
  { key: 'kds', label: 'Kitchen Board', description: 'Kitchen display board', section: 'Operations', route: '/kds' },
  { key: 'carwash.queue', label: 'Carwash Service Queue', description: 'Vehicle/carpet job queue and assignment', section: 'Car Wash', route: '/carwash' },
  { key: 'carwash.services', label: 'Car Wash Services catalogue', description: 'Service catalogue, prices and rates', section: 'Car Wash', route: '/admin/carwash-services' },
  { key: 'carwash.attendant_performance', label: 'Attendant Performance', description: 'Per-attendant jobs, revenue and totals', section: 'Car Wash', route: '/attendants' },
  { key: 'carwash.commissions', label: 'Commissions', description: 'Commission amounts earned per attendant/vehicle', section: 'Car Wash', route: '/attendants' },
  { key: 'carwash.commission_rates', label: 'Commission rates', description: 'Change per-service commission percentages', section: 'Car Wash', route: '/attendants' },
  { key: 'carwash.commission_payouts', label: 'Commission payouts', description: 'Mark earned commissions as paid/settled', section: 'Car Wash', route: '/attendants' },
  { key: 'sales_history', label: 'Sales History', description: 'Transaction history across units', section: 'Sales & Finance', route: '/sales-history' },
  { key: 'customers', label: 'Customers', description: 'Customer records', section: 'Sales & Finance', route: '/customers' },
  { key: 'petty_cash_finance', label: 'Petty Cash & Finance', description: 'Petty cash requests and finance operations', section: 'Sales & Finance', route: '/finance' },
  { key: 'business_reports', label: 'Business Reports', description: 'Sales and turnover reports', section: 'Sales & Finance', route: '/reports' },
  { key: 'fraud_security', label: 'Fraud & Security', description: 'Fraud and security reports', section: 'Sales & Finance', route: '/reports/fraud' },
  { key: 'loyalty', label: 'Loyalty Reconciliation', description: 'Loyalty points reconciliation', section: 'Sales & Finance', route: '/admin/loyalty' },
  { key: 'payroll', label: 'Staff Payroll', description: 'Payroll runs and payouts', section: 'Sales & Finance', route: '/admin/payroll' },
  { key: 'staff_registry', label: 'Staff Registry', description: 'Staff accounts, roles, suspend and delete', section: 'People', route: '/employees' },
  { key: 'branches', label: 'Branches & Locations', description: 'Branch management', section: 'Administration', route: '/admin/branches' },
  { key: 'digital_menu', label: 'Digital Menu Display', description: 'Public digital menu', section: 'Administration', route: '/admin/digital-menu' },
  { key: 'email', label: 'Email Communications', description: 'Email templates and sending', section: 'Administration', route: '/admin/email' },
  { key: 'telegram', label: 'Telegram Management', description: 'Telegram bot administration', section: 'Administration', route: '/admin/telegram' },
  { key: 'documents', label: 'OS Documents', description: 'Uploaded documents', section: 'Administration', route: '/admin/documents' },
  { key: 'support', label: 'Support Inbox', description: 'Support queries', section: 'Administration', route: '/admin/support' },
  { key: 'help', label: 'Help Guide', description: 'In-app help', section: 'Administration', route: '/admin/help' },
  { key: 'system_health', label: 'Database & System Health', description: 'Database telemetry', section: 'Administration', route: '/admin/database' },
  { key: 'system_errors', label: 'System Errors', description: 'System error log', section: 'Administration', route: '/admin/system-errors' },
  { key: 'access_matrix', label: 'Access Matrix', description: 'Role permission matrix', section: 'Administration', route: '/admin' },
  { key: 'admin.action_log', label: 'Admin Activity Log', description: 'Trace of destructive admin actions', section: 'Administration', route: '/admin/action-log' },
  { key: 'app_releases', label: 'App Release Manager', description: 'Mobile app releases', section: 'Administration', route: '/admin/app-manager' },
  { key: 'assets', label: 'Asset Library', description: 'Media assets', section: 'Administration', route: '/admin/assets' },
  { key: 'live_audio', label: 'Live Audio Support', description: 'Live audio sessions', section: 'Administration', route: '/admin/live-audio' },
  { key: 'intelligence', label: 'Business Intelligence', description: 'AI briefings and intelligence', section: 'Administration', route: '/admin/intelligence' },
];

const V: AccessLevel = 'view';
const M: AccessLevel = 'manage';

/** Role defaults mirroring current access (+ car-wash-cashier additions). */
export const ROLE_DEFAULTS: Record<string, Partial<Record<string, AccessLevel>>> = {
  SUPERVISOR: {
    dashboard: V, settings: V, inventory: M, 'inventory.cost_prices': V, services: M,
    suppliers: M, pos: M, kds: V, 'carwash.queue': M, 'carwash.attendant_performance': M,
    'carwash.commissions': V, 'carwash.commission_payouts': V,
    sales_history: V, customers: V, petty_cash_finance: M, business_reports: V,
    staff_registry: V, branches: V, documents: V, support: V, help: V, live_audio: V,
  },
  CASHIER: {
    dashboard: V, settings: V, pos: M, kds: V, sales_history: V, customers: V, petty_cash_finance: V,
  },
  CASHIER_CARWASH: {
    // Car wash cashier: commission management only (no service/queue nav).
    'carwash.attendant_performance': M,
    'carwash.commissions': M, 'carwash.commission_rates': M, 'carwash.commission_payouts': M,
    // Explicit denials override the CASHIER fallback below (car-wash data only).
    'carwash.queue': 'none', 'carwash.services': 'none', petty_cash_finance: 'none',
  },
  STOREKEEPER: {
    dashboard: V, settings: V, inventory: M, 'inventory.cost_prices': V, services: M,
    suppliers: M, pos: M,
  },
  ATTENDANT: {
    dashboard: V, settings: V, 'carwash.queue': M, 'carwash.attendant_performance': M, 'carwash.commissions': V,
  },
  KITCHEN: {
    settings: V, kds: M,
  },
  CLIENT: {},
};

export const FEATURE_ROLES = [
  'SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'CASHIER', 'CASHIER_CARWASH',
  'STOREKEEPER', 'ATTENDANT', 'KITCHEN', 'CLIENT',
] as const;

export function effectiveRoleKey(role: string | null | undefined, assignedUnits?: readonly string[] | null): string {
  const r = String(role || '').trim().toUpperCase();
  if (r === 'CASHIER' && (assignedUnits || []).some(u => String(u).toUpperCase() === 'CARWASH')) {
    return 'CASHIER_CARWASH';
  }
  return r;
}

const LEVEL_RANK: Record<AccessLevel, number> = { none: 0, view: 1, manage: 2 };
export function levelAtLeast(level: AccessLevel, min: AccessLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[min];
}

export interface FeatureAccessSubject {
  userId?: string | null;
  role?: string | null;
  isSuperAdmin?: boolean;
  status?: string | null;
  disabled?: boolean;
  assignedUnits?: readonly string[] | null;
}

export type FeatureLevelMaps = {
  defaults?: Record<string, Partial<Record<string, AccessLevel>>>;
  overrides?: Record<string, AccessLevel>; // feature_key -> level for this user
};

const BLOCKED = ['suspended', 'deactivated', 'deleted'];

export function resolveFeatureAccess(
  subject: FeatureAccessSubject,
  featureKey: string,
  maps: FeatureLevelMaps = {},
): AccessLevel {
  if (subject.disabled === true || BLOCKED.includes(String(subject.status || '').toLowerCase())) {
    return 'none';
  }
  const role = String(subject.role || '').trim().toUpperCase();
  if (subject.isSuperAdmin || role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'MANAGER') {
    return 'manage';
  }
  const override = maps.overrides?.[featureKey];
  if (override) return override;

  const defaults = maps.defaults && Object.keys(maps.defaults).length > 0
  ? { ...ROLE_DEFAULTS, ...maps.defaults }
  : ROLE_DEFAULTS;
  const roleKey = effectiveRoleKey(role, subject.assignedUnits);
  const byRoleKey = defaults[roleKey]?.[featureKey];
  if (byRoleKey) return byRoleKey;
  if (roleKey !== role) {
    const byBaseRole = defaults[role]?.[featureKey];
    if (byBaseRole) return byBaseRole;
  }
  return 'none';
}

export function hasFeatureAccess(
  subject: FeatureAccessSubject,
  featureKey: string,
  minLevel: AccessLevel = 'view',
  maps: FeatureLevelMaps = {},
): boolean {
  return levelAtLeast(resolveFeatureAccess(subject, featureKey, maps), minLevel);
}

/** Route path -> feature key (first match wins; specific before general). */
export const FEATURE_BY_PATH: Array<[string, string]> = [
  ['/admin/action-log', 'admin.action_log'],
  ['/admin/feature-access', 'staff_registry'],
  ['/admin/carwash-services', 'carwash.services'],
  ['/admin/loyalty', 'loyalty'],
  ['/admin/payroll', 'payroll'],
  ['/admin/branches', 'branches'],
  ['/admin/digital-menu', 'digital_menu'],
  ['/admin/email', 'email'],
  ['/admin/telegram', 'telegram'],
  ['/admin/documents', 'documents'],
  ['/admin/support', 'support'],
  ['/admin/help', 'help'],
  ['/admin/database', 'system_health'],
  ['/admin/system-errors', 'system_errors'],
  ['/admin/app-manager', 'app_releases'],
  ['/admin/assets', 'assets'],
  ['/admin/live-audio', 'live_audio'],
  ['/admin/intelligence', 'intelligence'],
  ['/admin', 'access_matrix'],
  ['/reports/fraud', 'fraud_security'],
  ['/reports', 'business_reports'],
  ['/attendants', 'carwash.attendant_performance'],
  ['/carwash/pos', 'pos'],
  ['/carwash', 'carwash.queue'],
  ['/lounge', 'pos'],
  ['/store', 'pos'],
  ['/inventory', 'inventory'],
  ['/suppliers', 'suppliers'],
  ['/employees', 'staff_registry'],
  ['/finance', 'petty_cash_finance'],
  ['/sales-history', 'sales_history'],
  ['/customers', 'customers'],
  ['/kds', 'kds'],
  ['/settings', 'settings'],
  ['/dashboard', 'dashboard'],
];

export function featureForPath(pathname: string): string | null {
  for (const [prefix, key] of FEATURE_BY_PATH) {
    if (pathname === prefix || pathname.startsWith(prefix + '/')) return key;
  }
  return null;
}
