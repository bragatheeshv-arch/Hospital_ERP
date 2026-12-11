import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight,
  BarChart3,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChevronsLeft,
  ClipboardList,
  CreditCard,
  FlaskConical,
  GitBranch,
  HeartPulse,
  LayoutDashboard,
  LayoutGrid,
  Package,
  Pill,
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Stethoscope,
  Truck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/utils/cn';

/**
 * Primary navigation.
 *
 * Items are filtered twice: the role gate mirrors the route guard, and the
 * permission gate mirrors the module authority. Branch-scoped items only render
 * when the session holds an accessible current branch (super admins always do).
 */

interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Any-of role gate. */
  roles?: readonly string[];
  /** Any-of permission gate. */
  permission?: string;
  /** Item operates on the selected branch and needs a valid branch scope. */
  branchScoped?: boolean;
  end?: boolean;
}

interface NavSection {
  label: string;
  items: NavItem[];
}

const ADMIN_AREA_ROLES = ['SUPER_ADMIN', 'ORGANIZATION_ADMIN'] as const;

const SECTIONS: NavSection[] = [
  {
    label: 'Administration',
    items: [
      {
        label: 'Organizations',
        to: '/admin/organizations',
        icon: Building2,
        roles: ['SUPER_ADMIN'],
        permission: 'ORG_READ',
      },
      {
        label: 'Branches',
        to: '/admin/branches',
        icon: GitBranch,
        roles: ['SUPER_ADMIN'],
        permission: 'BRANCH_READ',
      },
      {
        label: 'Departments',
        to: '/admin/departments',
        icon: LayoutGrid,
        roles: ['SUPER_ADMIN'],
        permission: 'DEPARTMENT_READ',
      },
      {
        label: 'Users',
        to: '/admin/users',
        icon: Users,
        roles: ADMIN_AREA_ROLES,
        permission: 'USER_READ',
      },
      {
        label: 'Roles & Permissions',
        to: '/admin/roles',
        icon: ShieldCheck,
        roles: ADMIN_AREA_ROLES,
        permission: 'ROLE_READ',
      },
      {
        label: 'System Settings',
        to: '/admin/settings',
        icon: Settings,
        roles: ADMIN_AREA_ROLES,
        permission: 'SETTINGS_READ',
      },
      {
        label: 'Audit Logs',
        to: '/admin/audit',
        icon: ScrollText,
        roles: ADMIN_AREA_ROLES,
        permission: 'AUDIT_READ',
      },
      {
        label: 'Organization Reports',
        to: '/admin/reports',
        icon: BarChart3,
        roles: ADMIN_AREA_ROLES,
        permission: 'REPORT_ORG_READ',
      },
    ],
  },
  {
    label: 'Clinical',
    items: [
      {
        label: 'Patients',
        to: '/branch/patients',
        icon: HeartPulse,
        permission: 'PATIENT_READ',
        branchScoped: true,
      },
      {
        label: 'Appointments',
        to: '/branch/appointments',
        icon: CalendarDays,
        permission: 'APPOINTMENT_READ',
        branchScoped: true,
      },
      {
        label: 'Doctors',
        to: '/branch/doctors',
        icon: Stethoscope,
        permission: 'DOCTOR_READ',
        branchScoped: true,
      },
      {
        label: 'Consultations',
        to: '/branch/consultations',
        icon: ClipboardList,
        permission: 'CONSULTATION_READ',
        branchScoped: true,
      },
      {
        label: 'Laboratory',
        to: '/branch/laboratory',
        icon: FlaskConical,
        permission: 'LAB_READ',
        branchScoped: true,
      },
    ],
  },
  {
    label: 'Operations',
    items: [
      {
        label: 'Pharmacy',
        to: '/branch/pharmacy',
        icon: Pill,
        permission: 'PHARMACY_READ',
        branchScoped: true,
      },
      {
        label: 'Inventory',
        to: '/branch/inventory',
        icon: Package,
        permission: 'INVENTORY_READ',
        branchScoped: true,
      },
      {
        label: 'Suppliers',
        to: '/branch/suppliers',
        icon: Truck,
        permission: 'INVENTORY_READ',
        branchScoped: true,
      },
      {
        label: 'Purchase Orders',
        to: '/branch/purchase-orders',
        icon: ShoppingCart,
        permission: 'INVENTORY_READ',
        branchScoped: true,
      },
      {
        label: 'Stock Transfers',
        to: '/branch/transfers',
        icon: ArrowLeftRight,
        permission: 'INVENTORY_READ',
        branchScoped: true,
      },
    ],
  },
  {
    label: 'Finance',
    items: [
      {
        label: 'Billing',
        to: '/branch/billing',
        icon: Receipt,
        permission: 'BILLING_READ',
        branchScoped: true,
      },
      {
        label: 'Payments',
        to: '/branch/payments',
        icon: CreditCard,
        permission: 'BILLING_READ',
        branchScoped: true,
      },
      {
        label: 'Reports',
        to: '/branch/reports',
        icon: BarChart3,
        permission: 'REPORT_BRANCH_READ',
        branchScoped: true,
      },
    ],
  },
  {
    label: 'People',
    items: [
      {
        label: 'HR',
        to: '/branch/hr',
        icon: Briefcase,
        permission: 'HR_READ',
        branchScoped: true,
      },
      {
        label: 'Staff',
        to: '/branch/staff',
        icon: UserCog,
        permission: 'HR_READ',
        branchScoped: true,
      },
      {
        label: 'Attendance',
        to: '/branch/attendance',
        icon: CalendarCheck,
        permission: 'HR_READ',
        branchScoped: true,
      },
    ],
  },
];

const ROUTE_TITLES: Array<{ path: string; label: string }> = [
  { path: '/admin', label: 'Central Dashboard' },
  { path: '/admin/organizations', label: 'Organizations' },
  { path: '/admin/branches', label: 'Branches' },
  { path: '/admin/departments', label: 'Departments' },
  { path: '/admin/users', label: 'Users' },
  { path: '/admin/roles', label: 'Roles & Permissions' },
  { path: '/admin/reports', label: 'Organization Reports' },
  { path: '/admin/audit', label: 'Audit Logs' },
  { path: '/admin/settings', label: 'System Settings' },
  { path: '/branch', label: 'Branch Dashboard' },
  { path: '/branch/patients', label: 'Patients' },
  { path: '/branch/appointments', label: 'Appointments' },
  { path: '/branch/doctors', label: 'Doctors' },
  { path: '/branch/consultations', label: 'Consultations' },
  { path: '/branch/laboratory', label: 'Laboratory' },
  { path: '/branch/pharmacy', label: 'Pharmacy' },
  { path: '/branch/inventory', label: 'Inventory' },
  { path: '/branch/suppliers', label: 'Suppliers' },
  { path: '/branch/purchase-orders', label: 'Purchase Orders' },
  { path: '/branch/transfers', label: 'Stock Transfers' },
  { path: '/branch/billing', label: 'Billing' },
  { path: '/branch/payments', label: 'Payments' },
  { path: '/branch/hr', label: 'Human Resources' },
  { path: '/branch/staff', label: 'Staff' },
  { path: '/branch/attendance', label: 'Attendance' },
  { path: '/branch/notifications', label: 'Notifications' },
  { path: '/branch/reports', label: 'Branch Reports' },
  { path: '/branch/profile', label: 'My Profile' },
  { path: '/unauthorized', label: 'Access Denied' },
];

/** Longest-prefix lookup used by the navbar breadcrumb. */
export function titleForPath(pathname: string): string {
  const matches = ROUTE_TITLES.filter(
    (route) => pathname === route.path || pathname.startsWith(`${route.path}/`),
  ).sort((a, b) => b.path.length - a.path.length);

  if (matches.length > 0) {
    const exactDetail = pathname.slice(matches[0].path.length);
    if (exactDetail.length > 1) {
      return `${matches[0].label} · Detail`;
    }
    return matches[0].label;
  }

  return 'MediCore ERP';
}

export interface SidebarProps {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({ collapsed, onToggleCollapsed, mobileOpen, onCloseMobile }: SidebarProps) {
  const { hasAnyRole, hasPermission, hasRole, currentBranchId, canAccessBranch } = useAuth();

  const isVisible = (item: NavItem): boolean => {
    if (item.roles && !hasAnyRole(item.roles)) return false;
    if (item.permission && !hasPermission(item.permission)) return false;
    if (item.branchScoped) {
      if (currentBranchId === null) return hasRole('SUPER_ADMIN');
      return canAccessBranch(currentBranchId);
    }
    return true;
  };

  const dashboard: NavItem = {
    label: 'Dashboard',
    to: hasRole('SUPER_ADMIN') ? '/admin' : '/branch',
    icon: LayoutDashboard,
    end: true,
  };

  const renderItem = (item: NavItem) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      onClick={onCloseMobile}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        cn(
          'group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
          isActive
            ? 'bg-blue-500/15 text-white ring-1 ring-inset ring-blue-400/30'
            : 'text-slate-400 hover:bg-white/5 hover:text-slate-100',
          collapsed && 'lg:justify-center lg:px-0',
        )
      }
    >
      {({ isActive }) => (
        <>
          <item.icon
            className={cn(
              'h-[18px] w-[18px] shrink-0 transition-colors',
              isActive ? 'text-blue-400' : 'text-slate-500 group-hover:text-slate-300',
            )}
            aria-hidden="true"
          />
          <span className={cn('truncate', collapsed && 'lg:hidden')}>{item.label}</span>
        </>
      )}
    </NavLink>
  );

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-40 bg-slate-950/60 transition-opacity lg:hidden',
          mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onCloseMobile}
        aria-hidden="true"
      />

      <aside
        aria-label="Main navigation"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[260px] flex-col border-r border-white/5 bg-navy-900 text-slate-300 transition-[transform,width] duration-200',
          mobileOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
          'lg:translate-x-0',
          collapsed ? 'lg:w-[72px]' : 'lg:w-[260px]',
        )}
      >
        <div
          className={cn(
            'flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-4',
            collapsed && 'lg:justify-center lg:px-0',
          )}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
            <HeartPulse className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className={cn('min-w-0 flex-1', collapsed && 'lg:hidden')}>
            <p className="truncate text-sm font-semibold tracking-tight text-white">MediCore ERP</p>
            <p className="truncate text-[11px] uppercase tracking-[0.12em] text-slate-500">
              Hospital Suite
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/5 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary">
          {renderItem(dashboard)}

          {SECTIONS.map((section) => {
            const items = section.items.filter(isVisible);
            if (items.length === 0) return null;

            return (
              <div key={section.label} className="pt-4">
                <p
                  className={cn(
                    'px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500',
                    collapsed && 'lg:hidden',
                  )}
                >
                  {section.label}
                </p>
                {collapsed && (
                  <div className="mx-2 mb-2 hidden border-t border-white/10 lg:block" aria-hidden="true" />
                )}
                <div className="space-y-1">{items.map(renderItem)}</div>
              </div>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-white/10 p-3">
          <button
            type="button"
            onClick={onToggleCollapsed}
            className={cn(
              'hidden w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium text-slate-400 transition-colors hover:bg-white/5 hover:text-white lg:flex',
              collapsed && 'lg:justify-center lg:px-0',
            )}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-pressed={collapsed}
          >
            <ChevronsLeft
              className={cn('h-[18px] w-[18px] shrink-0 transition-transform', collapsed && 'rotate-180')}
              aria-hidden="true"
            />
            <span className={cn('truncate', collapsed && 'lg:hidden')}>Collapse sidebar</span>
          </button>
          <p
            className={cn(
              'mt-2 px-2 text-[11px] leading-4 text-slate-600',
              collapsed && 'lg:hidden',
            )}
          >
            v1.0 · Medical ERP
          </p>
        </div>
      </aside>
    </>
  );
}
