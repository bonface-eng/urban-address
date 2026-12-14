import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';
import { TelegramIcon } from '@/components/icons/telegram-icon';
import { canRoleAccessUnitPath, getRoleBaselinePaths } from '@/lib/role-routing';
import {
  Activity,
  Award,
  Banknote,
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  Car,
  ChefHat,
  ClipboardList,
  Coffee,
  Contact,
  FileText,
  HardDrive,
  Image as ImageIcon,
  LayoutDashboard,
  MessageSquare,
  Mail,
  MonitorPlay,
  MonitorCheck,
  Package,
  Receipt,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  Truck,
  UserCircle,
  Users,
  AlertCircle,
} from 'lucide-react';

export type NavItem = {
  icon: LucideIcon | ComponentType<{ className?: string }>;
  label: string;
  href: string;
  superOnly?: boolean;
  unit?: 'LOUNGE' | 'STORE' | 'CARWASH';
  /** Feature registry key (lib/feature-access.ts) gating this item. */
  feature?: string;
};

export type NavGroup = {
  title: string;
  items: NavItem[];
};

/**
 * One source of truth for desktop and mobile navigation.
 * Hub landing pages are intentionally excluded; every destination is a real module.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Operations',
    items: [
      { icon: LayoutDashboard, label: 'Dashboard', href: '/dashboard', feature: 'dashboard' },
      { icon: UserCircle, label: 'Profile & Settings', href: '/settings', feature: 'settings' },
      { icon: ChefHat, label: 'Kitchen Board', href: '/kds', feature: 'kds', unit: 'LOUNGE' },
      { icon: Coffee, label: 'Lounge POS', href: '/lounge', feature: 'pos', unit: 'LOUNGE' },
      { icon: Store, label: 'Store POS', href: '/store', feature: 'pos', unit: 'STORE' },
      { icon: MonitorPlay, label: 'Carwash POS', href: '/carwash/pos', feature: 'pos', unit: 'CARWASH' },
    ],
  },
  {
    title: 'Sales & Finance',
    items: [
      { icon: ClipboardList, label: 'Sales History', href: '/sales-history', feature: 'sales_history' },
      { icon: Contact, label: 'Customers', href: '/customers', feature: 'customers' },
      { icon: Receipt, label: 'Petty Cash & Finance', href: '/finance', feature: 'petty_cash_finance' },
      { icon: BarChart3, label: 'Business Reports', href: '/reports', feature: 'business_reports' },
      { icon: ShieldAlert, label: 'Fraud & Security', href: '/reports/fraud', feature: 'fraud_security' },
      { icon: Award, label: 'Loyalty Reconciliation', href: '/admin/loyalty', feature: 'loyalty' },
    ],
  },
  {
    title: 'Inventory & Service',
    items: [
      { icon: Package, label: 'Inventory', href: '/inventory', feature: 'inventory' },
      { icon: Sparkles, label: 'Car Wash Services', href: '/admin/carwash-services', feature: 'carwash.services', superOnly: true },
      { icon: Truck, label: 'Suppliers', href: '/suppliers', feature: 'suppliers' },
      { icon: Car, label: 'Carwash Service Queue', href: '/carwash', feature: 'carwash.queue', unit: 'CARWASH' },
      { icon: Activity, label: 'Attendant Commissions', href: '/attendants', feature: 'carwash.attendant_performance', unit: 'CARWASH' },
    ],
  },
  {
    title: 'People',
    items: [
      { icon: Users, label: 'Staff Registry', href: '/employees', feature: 'staff_registry' },
      { icon: Banknote, label: 'Staff Payroll', href: '/admin/payroll', feature: 'payroll' },
    ],
  },
  {
    title: 'Administration',
    items: [
      { icon: Bot, label: 'Business Intelligence', href: '/admin/intelligence', feature: 'intelligence' },
      { icon: HardDrive, label: 'Database & System Health', href: '/admin/database', feature: 'system_health' },
      { icon: AlertCircle, label: 'System Errors', href: '/admin/system-errors', feature: 'system_errors', superOnly: true },
      { icon: ShieldCheck, label: 'Access Matrix', href: '/admin', feature: 'access_matrix', superOnly: true },
      { icon: ScrollText, label: 'Feature Access', href: '/admin/feature-access', feature: 'staff_registry', superOnly: true },
      { icon: Mail, label: 'Email Communications', href: '/admin/email', feature: 'email', superOnly: true },
      { icon: TelegramIcon, label: 'Telegram Management', href: '/admin/telegram', feature: 'telegram', superOnly: true },
      { icon: Building2, label: 'Branches & Locations', href: '/admin/branches', feature: 'branches', superOnly: true },
      { icon: MonitorPlay, label: 'Digital Menu Display', href: '/admin/digital-menu', feature: 'digital_menu', superOnly: true },
      { icon: Smartphone, label: 'App Release Manager', href: '/admin/app-manager', feature: 'app_releases', superOnly: true },
      { icon: ImageIcon, label: 'Asset Library', href: '/admin/assets', feature: 'assets', superOnly: true },
      { icon: MonitorCheck, label: 'Live Audio Support', href: '/admin/live-audio', feature: 'live_audio' },
      { icon: ScrollText, label: 'Admin Activity Log', href: '/admin/action-log', superOnly: true },
      { icon: MessageSquare, label: 'Support Inbox', href: '/admin/support', feature: 'support' },
      { icon: FileText, label: 'OS Documents', href: '/admin/documents', feature: 'documents' },
      { icon: BookOpen, label: 'Help Guide', href: '/admin/help', feature: 'help' },
    ],
  },
];

export type NavigationAccess = {
  role?: string | null;
  isSuperAdmin: boolean;
  assignedUnits?: string[];
  permMap?: Record<string, string[]> | null;
  /** Feature-access resolver (lib/feature-access.ts); when provided, an item
   *  whose feature resolves to "none" is hidden, and a granted feature
   *  (view/manage) can surface an item the baseline list would hide. */
  resolveFeature?: (featureKey: string) => 'none' | 'view' | 'manage';
};

export function getVisibleNavGroups({
  role,
  isSuperAdmin,
  assignedUnits = [],
  permMap,
  resolveFeature,
}: NavigationAccess): NavGroup[] {
  if (!role && !isSuperAdmin) return [];

  const baseline = getRoleBaselinePaths(role, isSuperAdmin, assignedUnits);
  const roleAllowed = permMap?.[role || ''] || [];
  const upperRole = String(role || '').toUpperCase();
  const effectiveUnits =
    assignedUnits.length > 0
      ? assignedUnits
      : upperRole === 'ATTENDANT'
        ? ['CARWASH']
        : upperRole === 'STOREKEEPER'
          ? ['STORE']
          : upperRole === 'KITCHEN'
            ? ['LOUNGE']
            : assignedUnits;

  return NAV_GROUPS.map(group => ({
    ...group,
    items: group.items.filter(item => {
      if (!role && !isSuperAdmin) return false;
      if (resolveFeature && item.feature) {
        const level = resolveFeature(item.feature);
        if (level === 'none') return false;
        if (item.unit && !canRoleAccessUnitPath(role, item.href, effectiveUnits)) return false;
        return true;
      }
      if (isSuperAdmin || baseline.includes('*')) return true;
      if (item.superOnly || !role) return false;
      if (item.unit && !canRoleAccessUnitPath(role, item.href, effectiveUnits)) return false;
      if (!baseline.includes(item.href) && !roleAllowed.includes(item.href)) return false;
      return true;
    }),
  })).filter(group => group.items.length > 0);
}
