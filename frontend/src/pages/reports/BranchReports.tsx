import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarDays,
  FlaskConical,
  PackageX,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Stethoscope,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { API_V1, http } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { DashboardCard } from '../../components/DashboardCard';
import { DatePicker } from '../../components/DatePicker';
import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { FormSelect } from '../../components/FormSelect';
import { PageHeader } from '../../components/PageHeader';
import { StatusBadge } from '../../components/StatusBadge';
import { extractErrorMessage } from '../../utils/errors';
import { formatCurrency, formatDate, formatNumber, formatPercent, humanize } from '../../utils/format';
import type { BranchDto } from '../../types/domain';

/**
 * Branch reports — every figure comes from `/api/v1/reports/*` at request
 * time; nothing is sample data.
 *
 * Shapes and parameter names mirror the backend exactly:
 * `com.medicalerp.report.dto.ReportDtos` + `ReportController` /
 * `DashboardController`. Note the wire contract differs from the looser
 * `src/types/domain.ts` report aliases: date params are `from`/`to` (not
 * `fromDate`/`toDate`), monthly series take `months`, the branch dashboard
 * fields are `todaysAppointments`/`newPatients`/…, department rows carry
 * `completedAppointments`, and the financial summary is
 * `invoiced`/`collected`/`outstanding`/`refunded`.
 *
 * Scope: a supplied `branchId` is validated server-side. Omitting it lets
 * the backend resolve org-wide for SUPER_ADMIN and the caller's home branch
 * for everyone else; this page still defaults branch users to their branch
 * explicitly (via `currentBranchId`) and only offers the omit/"all
 * branches" choice to SUPER_ADMIN.
 */

interface BranchDashboardDto {
  todaysAppointments: number;
  totalPatients: number;
  newPatients: number;
  pendingConsultations: number;
  pendingLabTests: number;
  lowStockCount: number;
  expiringProducts: number;
  todaysBilling: number;
  pendingPayments: number;
}

interface MonthlySeriesPoint {
  /** `YYYY-MM`. */
  month: string;
  value: number;
}

interface AppointmentStatusCount {
  status: string;
  count: number;
}

interface DepartmentActivityRow {
  departmentId: number | null;
  departmentName: string | null;
  appointments: number;
  completedAppointments: number;
}

interface FinancialSummaryDto {
  invoiced: number;
  collected: number;
  outstanding: number;
  refunded: number;
}

interface BranchComparisonRow {
  branchId: number;
  branchName: string;
  patients: number;
  appointments: number;
  revenue: number;
  outstanding: number;
}

const STATUS_COLORS: Record<string, string> = {
  SCHEDULED: '#2563eb',
  CONFIRMED: '#1e3a8a',
  CHECKED_IN: '#0284c7',
  IN_PROGRESS: '#d97706',
  COMPLETED: '#059669',
  CANCELLED: '#94a3b8',
  NO_SHOW: '#dc2626',
  PENDING: '#64748b',
};

const FALLBACK_COLORS = ['#2563eb', '#0284c7', '#0f766e', '#b45309', '#475569', '#1e40af', '#dc2626'];

const compactNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

function compactCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

/** Local `yyyy-MM-dd` (no UTC shift) for `<input type="date">`. */
function toInputDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function monthStartInput(): string {
  const now = new Date();
  return toInputDate(new Date(now.getFullYear(), now.getMonth(), 1));
}

/** Inclusive month span between two `yyyy-MM-dd` inputs, clamped to 1..24. */
function monthsInRange(from: string, to: string): number {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 12;
  const months =
    (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1;
  return Math.min(24, Math.max(1, months));
}

/** `2026-03` -> `Mar 2026`; unknown shapes pass through untouched. */
function formatMonthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  if (Number.isNaN(date.getTime())) return month;
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function ChartSkeleton() {
  return (
    <div className="space-y-3" aria-hidden="true">
      <div className="skeleton h-4 w-1/3 motion-reduce:animate-none" />
      <div className="skeleton h-64 w-full motion-reduce:animate-none" />
    </div>
  );
}

const TOOLTIP_STYLE = { borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 } as const;

export default function BranchReports() {
  const { currentBranchId, hasRole, hasPermission } = useAuth();

  const isSuperAdmin = hasRole('SUPER_ADMIN');
  const canReadBranchReports = hasPermission('REPORT_BRANCH_READ');
  const canReadOrgComparison = hasPermission('REPORT_ORG_READ');

  /* `undefined` follows the auth default branch; `null` omits `branchId`
     (SUPER_ADMIN only); a number pins a branch explicitly. */
  const [branchSelection, setBranchSelection] = useState<number | null | undefined>(undefined);
  const effectiveBranchId: number | null =
    branchSelection === undefined ? currentBranchId : branchSelection;

  const [fromDate, setFromDate] = useState<string>(() => monthStartInput());
  const [toDate, setToDate] = useState<string>(() => toInputDate(new Date()));
  const [refreshing, setRefreshing] = useState(false);

  const rangeError =
    fromDate && toDate && fromDate > toDate ? "'From' must be on or before 'To'." : null;
  const months = useMemo(() => monthsInRange(fromDate || toDate, toDate || fromDate), [fromDate, toDate]);

  const branchesQuery = useQuery({
    queryKey: ['branch-reports', 'branches', 'accessible'],
    queryFn: () => http.get<BranchDto[]>(`${API_V1}/branches/accessible`),
    enabled: canReadBranchReports,
    staleTime: 60_000,
  });
  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);

  const branchOptions = useMemo(() => {
    const options = branches.map((branch) => ({
      value: branch.id,
      label: branch.code ? `${branch.name} (${branch.code})` : branch.name,
    }));
    if (
      effectiveBranchId !== null &&
      !options.some((option) => option.value === effectiveBranchId)
    ) {
      options.unshift({ value: effectiveBranchId, label: `Branch #${effectiveBranchId}` });
    }
    if (isSuperAdmin) {
      return [{ value: '', label: 'All branches (organization)' }, ...options];
    }
    return options;
  }, [branches, effectiveBranchId, isSuperAdmin]);

  const selectedBranchName =
    effectiveBranchId !== null
      ? branches.find((branch) => branch.id === effectiveBranchId)?.name
      : undefined;

  const scopeLabel =
    effectiveBranchId !== null
      ? selectedBranchName
        ? `${selectedBranchName} (branch #${effectiveBranchId})`
        : `Branch #${effectiveBranchId}`
      : isSuperAdmin
        ? 'All branches in your organization'
        : 'Your default branch';

  const reportsEnabled = canReadBranchReports && !rangeError;

  const rangeParams = {
    branchId: effectiveBranchId ?? undefined,
    from: fromDate || undefined,
    to: toDate || undefined,
  };

  const dashboardQuery = useQuery({
    queryKey: ['branch-reports', 'dashboard', effectiveBranchId, fromDate, toDate],
    queryFn: () => http.get<BranchDashboardDto>(`${API_V1}/reports/branch`, { params: rangeParams }),
    enabled: reportsEnabled,
  });

  const patientsQuery = useQuery({
    queryKey: ['branch-reports', 'patients-monthly', effectiveBranchId, months],
    queryFn: () =>
      http.get<MonthlySeriesPoint[]>(`${API_V1}/reports/patients-monthly`, {
        params: { branchId: effectiveBranchId ?? undefined, months },
      }),
    enabled: reportsEnabled,
  });

  const revenueQuery = useQuery({
    queryKey: ['branch-reports', 'revenue-monthly', effectiveBranchId, months],
    queryFn: () =>
      http.get<MonthlySeriesPoint[]>(`${API_V1}/reports/revenue-monthly`, {
        params: { branchId: effectiveBranchId ?? undefined, months },
      }),
    enabled: reportsEnabled,
  });

  const statusQuery = useQuery({
    queryKey: ['branch-reports', 'appointment-status', effectiveBranchId, fromDate, toDate],
    queryFn: () =>
      http.get<AppointmentStatusCount[]>(`${API_V1}/reports/appointment-status`, {
        params: rangeParams,
      }),
    enabled: reportsEnabled,
  });

  const departmentQuery = useQuery({
    queryKey: ['branch-reports', 'department-activity', effectiveBranchId, fromDate, toDate],
    queryFn: () =>
      http.get<DepartmentActivityRow[]>(`${API_V1}/reports/department-activity`, {
        params: rangeParams,
      }),
    enabled: reportsEnabled,
  });

  const financialQuery = useQuery({
    queryKey: ['branch-reports', 'financial', effectiveBranchId, fromDate, toDate],
    queryFn: () => http.get<FinancialSummaryDto>(`${API_V1}/reports/financial`, { params: rangeParams }),
    enabled: reportsEnabled,
  });

  /* Organisation-wide comparison; only attempted when permitted. */
  const comparisonQuery = useQuery({
    queryKey: ['branch-reports', 'branch-comparison', fromDate, toDate],
    queryFn: () =>
      http.get<BranchComparisonRow[]>(`${API_V1}/reports/branch-comparison`, {
        params: { from: fromDate || undefined, to: toDate || undefined },
      }),
    enabled: reportsEnabled && canReadOrgComparison,
  });

  const dashboard = dashboardQuery.data;
  const financial = financialQuery.data;

  const patientsSeries = useMemo(
    () =>
      (patientsQuery.data ?? []).map((point) => ({
        month: point.month,
        value: Number(point.value ?? 0),
      })),
    [patientsQuery.data],
  );
  const revenueSeries = useMemo(
    () =>
      (revenueQuery.data ?? []).map((point) => ({
        month: point.month,
        value: Number(point.value ?? 0),
      })),
    [revenueQuery.data],
  );
  const patientsTotal = useMemo(
    () => patientsSeries.reduce((total, point) => total + point.value, 0),
    [patientsSeries],
  );
  const revenueTotal = useMemo(
    () => revenueSeries.reduce((total, point) => total + point.value, 0),
    [revenueSeries],
  );

  const statusData = useMemo(
    () =>
      (statusQuery.data ?? []).map((point, index) => ({
        status: point.status,
        name: humanize(point.status),
        value: point.count,
        color: STATUS_COLORS[point.status] ?? FALLBACK_COLORS[index % FALLBACK_COLORS.length],
      })),
    [statusQuery.data],
  );
  const statusTotal = useMemo(
    () => statusData.reduce((total, entry) => total + entry.value, 0),
    [statusData],
  );

  const departmentRows = departmentQuery.data ?? [];
  const departmentTotals = useMemo(
    () =>
      departmentRows.reduce(
        (totals, row) => ({
          appointments: totals.appointments + row.appointments,
          completed: totals.completed + row.completedAppointments,
        }),
        { appointments: 0, completed: 0 },
      ),
    [departmentRows],
  );

  async function refreshAll() {
    setRefreshing(true);
    try {
      const refetches: Promise<unknown>[] = [
        dashboardQuery.refetch(),
        patientsQuery.refetch(),
        revenueQuery.refetch(),
        statusQuery.refetch(),
        departmentQuery.refetch(),
        financialQuery.refetch(),
      ];
      if (canReadOrgComparison) refetches.push(comparisonQuery.refetch());
      await Promise.all(refetches);
    } finally {
      setRefreshing(false);
    }
  }

  const collectedShare =
    financial && financial.invoiced > 0 ? financial.collected / financial.invoiced : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Branch reports"
        description="Operational and financial performance for the selected branch over the chosen period."
        breadcrumb={[{ label: 'Branch', to: '/branch' }, { label: 'Reports' }]}
        actions={
          <button
            type="button"
            onClick={refreshAll}
            disabled={refreshing || !canReadBranchReports}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={refreshing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {!canReadBranchReports ? (
        <section className="rounded-xl border border-slate-200 bg-white shadow-card">
          <EmptyState
            icon={ShieldAlert}
            title="No branch report access"
            description="Your role does not include REPORT_BRANCH_READ, so branch performance figures cannot be loaded."
          />
        </section>
      ) : (
        <>
          <section
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-card"
            aria-label="Report filters"
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <FormSelect
                label="Branch"
                options={branchOptions}
                value={effectiveBranchId === null ? '' : String(effectiveBranchId)}
                disabled={branchesQuery.isLoading}
                onChange={(event) => {
                  const next = event.target.value;
                  setBranchSelection(next === '' ? null : Number(next));
                }}
                hint={
                  branchesQuery.isError
                    ? 'Branch list unavailable — your current selection is still applied.'
                    : branchesQuery.isLoading
                      ? 'Loading branches…'
                      : undefined
                }
              />
              <DatePicker
                label="From"
                value={fromDate}
                max={toDate || undefined}
                onChange={(event) => setFromDate(event.target.value)}
              />
              <DatePicker
                label="To"
                value={toDate}
                min={fromDate || undefined}
                onChange={(event) => setToDate(event.target.value)}
              />
            </div>
            {rangeError ? (
              <p
                role="alert"
                className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
              >
                {rangeError}
              </p>
            ) : (
              <p className="mt-4 text-xs text-slate-500">
                Showing <span className="font-medium text-slate-700">{scopeLabel}</span> ·{' '}
                {formatDate(fromDate)} – {formatDate(toDate)}. Monthly series cover the last{' '}
                {months} month{months === 1 ? '' : 's'}.
              </p>
            )}
          </section>

          {/* Branch dashboard snapshot (`/reports/branch`) */}
          <section aria-labelledby="branch-snapshot-heading">
            <h2 id="branch-snapshot-heading" className="sr-only">
              Branch snapshot
            </h2>
            {dashboardQuery.isError ? (
              <div className="rounded-xl border border-slate-200 bg-white shadow-card">
                <ErrorState
                  title="Branch snapshot unavailable"
                  message={extractErrorMessage(dashboardQuery.error)}
                  onRetry={() => dashboardQuery.refetch()}
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <DashboardCard
                  title="Today's appointments"
                  value={dashboard ? formatNumber(dashboard.todaysAppointments) : '—'}
                  icon={CalendarDays}
                  tone="info"
                  loading={dashboardQuery.isLoading}
                />
                <DashboardCard
                  title="Total patients"
                  value={dashboard ? formatNumber(dashboard.totalPatients) : '—'}
                  icon={Users}
                  loading={dashboardQuery.isLoading}
                />
                <DashboardCard
                  title="New patients in range"
                  value={dashboard ? formatNumber(dashboard.newPatients) : '—'}
                  hint={`${formatDate(fromDate)} – ${formatDate(toDate)}`}
                  icon={UserPlus}
                  loading={dashboardQuery.isLoading}
                />
                <DashboardCard
                  title="Pending consultations"
                  value={dashboard ? formatNumber(dashboard.pendingConsultations) : '—'}
                  icon={Stethoscope}
                  loading={dashboardQuery.isLoading}
                />
                <DashboardCard
                  title="Pending lab tests"
                  value={dashboard ? formatNumber(dashboard.pendingLabTests) : '—'}
                  icon={FlaskConical}
                  loading={dashboardQuery.isLoading}
                />
                <DashboardCard
                  title="Low stock items"
                  value={dashboard ? formatNumber(dashboard.lowStockCount) : '—'}
                  icon={PackageX}
                  tone={dashboard && dashboard.lowStockCount > 0 ? 'warning' : 'default'}
                  loading={dashboardQuery.isLoading}
                />
                <DashboardCard
                  title="Expiring products"
                  value={dashboard ? formatNumber(dashboard.expiringProducts) : '—'}
                  hint="Expiring within 90 days"
                  icon={AlertTriangle}
                  tone={dashboard && dashboard.expiringProducts > 0 ? 'warning' : 'default'}
                  loading={dashboardQuery.isLoading}
                />
                <DashboardCard
                  title="Today's billing"
                  value={dashboard ? formatCurrency(dashboard.todaysBilling) : '—'}
                  hint="Invoiced today"
                  icon={Receipt}
                  loading={dashboardQuery.isLoading}
                />
                <DashboardCard
                  title="Pending payments"
                  value={dashboard ? formatCurrency(dashboard.pendingPayments) : '—'}
                  hint="Outstanding balance"
                  icon={Wallet}
                  tone="warning"
                  loading={dashboardQuery.isLoading}
                />
              </div>
            )}
          </section>

          {/* Financial summary (`/reports/financial`) */}
          <section aria-labelledby="financial-heading" className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="financial-heading" className="text-sm font-semibold text-slate-900">
                Financial summary
              </h2>
              <span className="text-xs text-slate-500">
                {formatDate(fromDate)} – {formatDate(toDate)}
              </span>
            </div>
            {financialQuery.isError ? (
              <div className="rounded-xl border border-slate-200 bg-white shadow-card">
                <ErrorState
                  title="Financial summary unavailable"
                  message={extractErrorMessage(financialQuery.error)}
                  onRetry={() => financialQuery.refetch()}
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <DashboardCard
                  title="Invoiced"
                  value={financial ? formatCurrency(financial.invoiced) : '—'}
                  hint="Invoices issued in range"
                  icon={Receipt}
                  loading={financialQuery.isLoading}
                />
                <DashboardCard
                  title="Collected"
                  value={financial ? formatCurrency(financial.collected) : '—'}
                  hint={
                    collectedShare !== null
                      ? `${formatPercent(collectedShare)} of invoiced`
                      : 'Payments received in range'
                  }
                  icon={Wallet}
                  tone="success"
                  loading={financialQuery.isLoading}
                />
                <DashboardCard
                  title="Outstanding"
                  value={financial ? formatCurrency(financial.outstanding) : '—'}
                  hint="Balance due on issued invoices"
                  icon={AlertTriangle}
                  tone="warning"
                  loading={financialQuery.isLoading}
                />
                <DashboardCard
                  title="Refunded"
                  value={financial ? formatCurrency(financial.refunded) : '—'}
                  hint="Refunded invoices in range"
                  icon={RefreshCw}
                  tone="danger"
                  loading={financialQuery.isLoading}
                />
              </div>
            )}
          </section>

          {/* Monthly series (`/reports/patients-monthly`, `/reports/revenue-monthly`) */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <section
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-card"
              aria-labelledby="patients-monthly-heading"
            >
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h2 id="patients-monthly-heading" className="text-sm font-semibold text-slate-900">
                    Patients registered
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">New patients per month, last {months} months.</p>
                </div>
                <span className="text-xs font-medium tabular-nums text-slate-500">
                  {patientsSeries.length > 0 ? formatNumber(patientsTotal) : '—'}
                </span>
              </div>
              {patientsQuery.isLoading ? (
                <ChartSkeleton />
              ) : patientsQuery.isError ? (
                <ErrorState
                  title="Patient trend unavailable"
                  message={extractErrorMessage(patientsQuery.error)}
                  onRetry={() => patientsQuery.refetch()}
                />
              ) : patientsSeries.length === 0 ? (
                <EmptyState
                  title="No patient registrations yet"
                  description="Monthly registrations appear once patients are created in this scope."
                />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={patientsSeries} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="month"
                        tickFormatter={formatMonthLabel}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={{ stroke: '#e2e8f0' }}
                        tickLine={false}
                        minTickGap={24}
                      />
                      <YAxis
                        tickFormatter={(value: number) => compactNumber.format(value)}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        width={48}
                        allowDecimals={false}
                      />
                      <Tooltip
                        formatter={(value) => [
                          formatNumber(typeof value === 'number' ? value : Number(value)),
                          'Patients',
                        ]}
                        labelFormatter={(label) => formatMonthLabel(String(label))}
                        contentStyle={TOOLTIP_STYLE}
                      />
                      <Bar dataKey="value" name="Patients" fill="#1e3a8a" radius={[4, 4, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-card"
              aria-labelledby="revenue-monthly-heading"
            >
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h2 id="revenue-monthly-heading" className="text-sm font-semibold text-slate-900">
                    Revenue collected
                  </h2>
                  <p className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500">
                    <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                    Payments received per month, last {months} months.
                  </p>
                </div>
                <span className="text-xs font-medium tabular-nums text-slate-500">
                  {revenueSeries.length > 0 ? formatCurrency(revenueTotal) : '—'}
                </span>
              </div>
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
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={{ stroke: '#e2e8f0' }}
                        tickLine={false}
                        minTickGap={24}
                      />
                      <YAxis
                        tickFormatter={(value: number) => compactCurrency(value)}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        width={72}
                      />
                      <Tooltip
                        formatter={(value) => [
                          formatCurrency(typeof value === 'number' ? value : Number(value)),
                          'Collected',
                        ]}
                        labelFormatter={(label) => formatMonthLabel(String(label))}
                        contentStyle={TOOLTIP_STYLE}
                      />
                      <Line
                        type="monotone"
                        dataKey="value"
                        name="Collected"
                        stroke="#2563eb"
                        strokeWidth={2}
                        dot={{ r: 3, fill: '#2563eb' }}
                        activeDot={{ r: 5 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* Appointment-status breakdown + department activity */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
            <section
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-card xl:col-span-2"
              aria-labelledby="appointment-status-heading"
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 id="appointment-status-heading" className="text-sm font-semibold text-slate-900">
                  Appointment status
                </h2>
                <span className="text-xs text-slate-500">
                  {formatDate(fromDate)} – {formatDate(toDate)}
                </span>
              </div>
              {statusQuery.isLoading ? (
                <ChartSkeleton />
              ) : statusQuery.isError ? (
                <ErrorState
                  title="Appointment status unavailable"
                  message={extractErrorMessage(statusQuery.error)}
                  onRetry={() => statusQuery.refetch()}
                />
              ) : statusData.length === 0 ? (
                <EmptyState
                  title="No appointments in range"
                  description="Status counts appear once appointments fall inside the selected period."
                />
              ) : (
                <div className="grid items-center gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={statusData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={52}
                          outerRadius={82}
                          paddingAngle={2}
                        >
                          {statusData.map((entry) => (
                            <Cell key={entry.status} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value) => [
                            formatNumber(typeof value === 'number' ? value : Number(value)),
                            'Appointments',
                          ]}
                          contentStyle={TOOLTIP_STYLE}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {statusData.map((entry) => (
                      <li key={entry.status} className="flex items-center gap-3 py-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: entry.color }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">
                          <StatusBadge status={entry.status} />
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-sm font-semibold tabular-nums text-slate-900">
                            {formatNumber(entry.value)}
                          </span>
                          <span className="block text-xs tabular-nums text-slate-500">
                            {statusTotal > 0 ? formatPercent(entry.value / statusTotal) : '—'}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section
              className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-card xl:col-span-3"
              aria-labelledby="department-activity-heading"
            >
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <h2 id="department-activity-heading" className="text-sm font-semibold text-slate-900">
                  Department activity
                </h2>
                <span className="text-xs text-slate-500">
                  {formatDate(fromDate)} – {formatDate(toDate)}
                </span>
              </div>
              {departmentQuery.isLoading ? (
                <div className="space-y-3 p-5" aria-hidden="true">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <div key={index} className="skeleton h-10 motion-reduce:animate-none" />
                  ))}
                </div>
              ) : departmentQuery.isError ? (
                <ErrorState
                  title="Department activity unavailable"
                  message={extractErrorMessage(departmentQuery.error)}
                  onRetry={() => departmentQuery.refetch()}
                />
              ) : departmentRows.length === 0 ? (
                <EmptyState
                  title="No department activity"
                  description="Appointments in the selected period will be grouped here by department."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                        <th scope="col" className="px-5 py-3 font-medium">
                          Department
                        </th>
                        <th scope="col" className="px-5 py-3 text-right font-medium">
                          Appointments
                        </th>
                        <th scope="col" className="px-5 py-3 text-right font-medium">
                          Completed
                        </th>
                        <th scope="col" className="px-5 py-3 text-right font-medium">
                          Completion rate
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {departmentRows.map((row, index) => (
                        <tr key={row.departmentId ?? `unassigned-${index}`} className="hover:bg-slate-50">
                          <td className="px-5 py-3 font-medium text-slate-900">
                            {row.departmentName || 'Unassigned'}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums text-slate-700">
                            {formatNumber(row.appointments)}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums text-slate-700">
                            {formatNumber(row.completedAppointments)}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums text-slate-700">
                            {row.appointments > 0
                              ? formatPercent(row.completedAppointments / row.appointments)
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                        <td className="px-5 py-3">Total</td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatNumber(departmentTotals.appointments)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {formatNumber(departmentTotals.completed)}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">
                          {departmentTotals.appointments > 0
                            ? formatPercent(departmentTotals.completed / departmentTotals.appointments)
                            : '—'}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* Branch comparison — only when REPORT_ORG_READ is permitted */}
          {canReadOrgComparison ? (
            <section
              className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-card"
              aria-labelledby="branch-comparison-heading"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
                <div>
                  <h2 id="branch-comparison-heading" className="text-sm font-semibold text-slate-900">
                    Branch comparison
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    All permitted branches for {formatDate(fromDate)} – {formatDate(toDate)}.
                  </p>
                </div>
              </div>
              {comparisonQuery.isLoading ? (
                <div className="p-5">
                  <ChartSkeleton />
                </div>
              ) : comparisonQuery.isError ? (
                <ErrorState
                  title="Branch comparison unavailable"
                  message={extractErrorMessage(comparisonQuery.error)}
                  onRetry={() => comparisonQuery.refetch()}
                />
              ) : (comparisonQuery.data ?? []).length === 0 ? (
                <EmptyState
                  title="No branch activity yet"
                  description="Once branches record activity in this period, the comparison appears here."
                />
              ) : (
                <>
                  <div className="h-72 w-full p-5 pb-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={comparisonQuery.data ?? []} margin={{ top: 8, right: 12, bottom: 24, left: 0 }} barGap={4}>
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
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                          width={72}
                        />
                        <Tooltip
                          formatter={(value) =>
                            formatCurrency(typeof value === 'number' ? value : Number(value))
                          }
                          contentStyle={TOOLTIP_STYLE}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar
                          dataKey="revenue"
                          name="Collected"
                          fill="#2563eb"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={36}
                        />
                        <Bar
                          dataKey="outstanding"
                          name="Outstanding"
                          fill="#d97706"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={36}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="overflow-x-auto px-5 pb-5 pt-4">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead>
                        <tr className="border-y border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                          <th scope="col" className="px-4 py-3 font-medium">
                            Branch
                          </th>
                          <th scope="col" className="px-4 py-3 text-right font-medium">
                            Patients
                          </th>
                          <th scope="col" className="px-4 py-3 text-right font-medium">
                            Appointments
                          </th>
                          <th scope="col" className="px-4 py-3 text-right font-medium">
                            Collected
                          </th>
                          <th scope="col" className="px-4 py-3 text-right font-medium">
                            Outstanding
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(comparisonQuery.data ?? []).map((row) => (
                          <tr key={row.branchId} className="hover:bg-slate-50">
                            <td className="px-4 py-3 font-medium text-slate-900">
                              {row.branchName || `Branch #${row.branchId}`}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                              {formatNumber(row.patients)}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                              {formatNumber(row.appointments)}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                              {formatCurrency(row.revenue)}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                              {formatCurrency(row.outstanding)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          ) : null}

          <p className="text-xs text-slate-500">
            Figures are computed by the reports API at request time for {scopeLabel}. Today's
            appointments, pending items and stock alerts reflect the current snapshot; new-patient,
            appointment-status and financial figures follow the selected range.
          </p>
        </>
      )}
    </div>
  );
}
