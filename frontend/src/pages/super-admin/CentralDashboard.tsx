import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarCheck2,
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { API_V1, http } from '@/api/client';
import { DashboardCard } from '@/components/DashboardCard';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { extractErrorMessage } from '@/utils/errors';
import { formatCurrency, formatNumber } from '@/utils/format';
import { formatMonthLabel } from './shared';

/**
 * Platform landing page for SUPER_ADMIN.
 *
 * Every figure comes from `/api/v1/reports/*`; nothing is derived from sample
 * data. The dashboard query is organization-wide, the monthly series is the
 * last 12 months and the bar chart compares branches across the organization.
 */

interface SuperAdminDashboardDto {
  totalBranches: number;
  activeBranches: number;
  totalPatients: number;
  newPatients: number;
  totalAppointments: number;
  completedAppointments: number;
  pendingAppointments: number;
  totalStaff: number;
  totalPharmacySales: number;
  totalLabRequests: number;
  totalRevenue: number;
  outstandingPayments: number;
}

interface MonthlySeriesPoint {
  month: string;
  value: number;
}

interface BranchComparisonRow {
  branchId: number;
  branchName: string;
  patients: number;
  appointments: number;
  revenue: number;
  outstanding: number;
}

const QUICK_LINKS: Array<{
  to: string;
  label: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    to: '/admin/branches',
    label: 'Branches',
    description: 'Open, edit and deactivate locations.',
    icon: Building2,
  },
  {
    to: '/admin/users',
    label: 'Users & access',
    description: 'Staff accounts, roles and branch assignments.',
    icon: Users,
  },
  {
    to: '/admin/roles',
    label: 'Roles & permissions',
    description: 'Review the RBAC matrix per role.',
    icon: ShieldCheck,
  },
  {
    to: '/admin/reports',
    label: 'Reports',
    description: 'Financial, clinical and audit summaries.',
    icon: BarChart3,
  },
  {
    to: '/admin/audit',
    label: 'Audit trail',
    description: 'Every recorded administrative action.',
    icon: ScrollText,
  },
  {
    to: '/admin/settings',
    label: 'System settings',
    description: 'Platform and organization configuration.',
    icon: Settings,
  },
];

const CHART_COLORS = {
  revenue: '#2563eb',
  outstanding: '#f59e0b',
};

const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

function compactCurrency(value: number): string {
  const compact = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  return compact.format(value);
}

function ChartSkeleton() {
  return (
    <div className="space-y-3" aria-hidden="true">
      <div className="skeleton h-4 w-1/3 motion-reduce:animate-none" />
      <div className="skeleton h-64 w-full motion-reduce:animate-none" />
    </div>
  );
}

export default function CentralDashboard() {
  const dashboardQuery = useQuery({
    queryKey: ['super-admin', 'dashboard', 'organization'],
    queryFn: () =>
      http.get<SuperAdminDashboardDto>(`${API_V1}/reports/organization`),
  });

  const revenueQuery = useQuery({
    queryKey: ['super-admin', 'dashboard', 'revenue-monthly'],
    queryFn: () =>
      http.get<MonthlySeriesPoint[]>(`${API_V1}/reports/revenue-monthly`, {
        params: { months: 12 },
      }),
  });

  const comparisonQuery = useQuery({
    queryKey: ['super-admin', 'dashboard', 'branch-comparison'],
    queryFn: () =>
      http.get<BranchComparisonRow[]>(`${API_V1}/reports/branch-comparison`),
  });

  const summary = dashboardQuery.data;
  const revenueSeries = revenueQuery.data ?? [];
  const comparisonSeries = comparisonQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organization overview"
        description="Live rollup across every branch in this organization."
        breadcrumb={[{ label: 'Administration', to: '/admin' }, { label: 'Overview' }]}
      />

      {dashboardQuery.isError ? (
        <div className="card">
          <ErrorState
            title="Could not load the dashboard"
            message={extractErrorMessage(dashboardQuery.error)}
            onRetry={() => dashboardQuery.refetch()}
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <DashboardCard
            title="Branches"
            value={summary ? formatNumber(summary.totalBranches) : '—'}
            hint={summary ? `${formatNumber(summary.activeBranches)} active` : undefined}
            icon={Building2}
            tone="info"
            loading={dashboardQuery.isLoading}
          />
          <DashboardCard
            title="Patients"
            value={summary ? formatNumber(summary.totalPatients) : '—'}
            hint={summary ? `${formatNumber(summary.newPatients)} registered in range` : undefined}
            icon={Users}
            loading={dashboardQuery.isLoading}
          />
          <DashboardCard
            title="Appointments"
            value={summary ? formatNumber(summary.totalAppointments) : '—'}
            hint={
              summary
                ? `${formatNumber(summary.completedAppointments)} completed · ${formatNumber(
                    summary.pendingAppointments,
                  )} pending`
                : undefined
            }
            icon={CalendarCheck2}
            loading={dashboardQuery.isLoading}
          />
          <DashboardCard
            title="Active staff"
            value={summary ? formatNumber(summary.totalStaff) : '—'}
            hint={summary ? `${formatNumber(summary.totalLabRequests)} lab requests in range` : undefined}
            icon={UserCog}
            loading={dashboardQuery.isLoading}
          />
          <DashboardCard
            title="Revenue collected"
            value={summary ? formatCurrency(summary.totalRevenue) : '—'}
            hint={summary ? `${formatCurrency(summary.totalPharmacySales)} pharmacy sales` : undefined}
            icon={Wallet}
            tone="success"
            loading={dashboardQuery.isLoading}
          />
          <DashboardCard
            title="Outstanding"
            value={summary ? formatCurrency(summary.outstandingPayments) : '—'}
            hint="Unpaid balance on issued invoices"
            icon={Receipt}
            tone="warning"
            loading={dashboardQuery.isLoading}
          />
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="card p-5" aria-labelledby="revenue-trend-heading">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="revenue-trend-heading" className="text-sm font-semibold text-slate-900">
                Revenue trend
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Collected payments, last 12 months, organization-wide.
              </p>
            </div>
            <span className="text-xs font-medium tabular-nums text-slate-500">
              {revenueSeries.length > 0
                ? formatCurrency(revenueSeries.reduce((total, point) => total + point.value, 0))
                : '—'}
            </span>
          </div>

          <div className="mt-4">
            {revenueQuery.isLoading ? (
              <ChartSkeleton />
            ) : revenueQuery.isError ? (
              <ErrorState
                title="Revenue trend unavailable"
                message={extractErrorMessage(revenueQuery.error)}
                onRetry={() => revenueQuery.refetch()}
              />
            ) : revenueSeries.length === 0 ? (
              <EmptyState
                title="No revenue recorded yet"
                description="Payments booked against invoices will appear here month by month."
              />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={revenueSeries} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="month"
                      tickFormatter={formatMonthLabel}
                      tick={{ fontSize: 12, fill: '#64748b' }}
                      axisLine={{ stroke: '#e2e8f0' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(value: number) => compactNumber.format(value)}
                      tick={{ fontSize: 12, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      width={56}
                    />
                    <Tooltip
                      formatter={(value) =>
                        formatCurrency(typeof value === 'number' ? value : Number(value))
                      }
                      labelFormatter={(label) => formatMonthLabel(String(label))}
                      contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="value"
                      name="Collected"
                      stroke={CHART_COLORS.revenue}
                      strokeWidth={2}
                      dot={{ r: 3, strokeWidth: 1 }}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>

        <section className="card p-5" aria-labelledby="branch-comparison-heading">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="branch-comparison-heading" className="text-sm font-semibold text-slate-900">
                Branch comparison
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Revenue collected versus outstanding balance by branch.
              </p>
            </div>
            <Link
              to="/admin/branches"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              All branches
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-4">
            {comparisonQuery.isLoading ? (
              <ChartSkeleton />
            ) : comparisonQuery.isError ? (
              <ErrorState
                title="Branch comparison unavailable"
                message={extractErrorMessage(comparisonQuery.error)}
                onRetry={() => comparisonQuery.refetch()}
              />
            ) : comparisonSeries.length === 0 ? (
              <EmptyState
                title="No branch activity yet"
                description="Once branches record payments, the comparison appears here."
              />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={comparisonSeries}
                    margin={{ top: 8, right: 12, bottom: 24, left: 0 }}
                    barGap={4}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="branchName"
                      interval={0}
                      angle={-18}
                      textAnchor="end"
                      height={56}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={{ stroke: '#e2e8f0' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(value: number) => compactCurrency(value)}
                      tick={{ fontSize: 12, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      width={72}
                    />
                    <Tooltip
                      formatter={(value) =>
                        formatCurrency(typeof value === 'number' ? value : Number(value))
                      }
                      contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar
                      dataKey="revenue"
                      name="Collected"
                      fill={CHART_COLORS.revenue}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                    <Bar
                      dataKey="outstanding"
                      name="Outstanding"
                      fill={CHART_COLORS.outstanding}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>
      </div>

      <section aria-labelledby="quick-links-heading">
        <h2 id="quick-links-heading" className="text-sm font-semibold text-slate-900">
          Administration
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {QUICK_LINKS.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                key={link.to}
                to={link.to}
                className="group flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-blue-200 hover:bg-blue-50/40"
              >
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 group-hover:bg-blue-100 group-hover:text-blue-700">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-slate-900">{link.label}</span>
                  <span className="mt-0.5 block text-xs text-slate-500">{link.description}</span>
                </span>
                <ArrowRight
                  className="ml-auto h-4 w-4 shrink-0 text-slate-300 group-hover:text-blue-500"
                  aria-hidden="true"
                />
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
