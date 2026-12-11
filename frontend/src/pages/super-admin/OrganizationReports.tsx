import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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
  Building2,
  CalendarCheck2,
  Download,
  Receipt,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import { reportsApi } from '@/services/reports';
import { useAuth } from '@/context/AuthContext';
import { DashboardCard } from '@/components/DashboardCard';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { FilterPanel } from '@/components/FilterPanel';
import { FormInput } from '@/components/FormInput';
import { PageHeader } from '@/components/PageHeader';
import type {
  BranchComparisonParams,
  BranchComparisonRow,
  ReportDateRangeParams,
} from '@/types/domain';
import { extractErrorMessage } from '@/utils/errors';
import { formatCurrency, formatDate, formatNumber, formatPercent } from '@/utils/format';
import { buildCsv, downloadCsv, formatMonthLabel, monthsInRange } from './shared';

/**
 * Organization reporting.
 *
 * Every figure is read live from the reports API:
 * - `GET /reports/organization?branchId` is not used here; the org rollup is
 *   `GET /reports/organization?from=&to=` (`REPORT_ORG_READ`).
 * - `GET /reports/branch-comparison?from=&to=` (`REPORT_ORG_READ`).
 * - `GET /reports/patients-monthly?months=` and
 *   `GET /reports/revenue-monthly?months=` (`REPORT_BRANCH_READ`); the month
 *   span is derived from the picked date range via `monthsInRange`.
 *
 * The backend names its range params `from`/`to` (LocalDate), so they are
 * passed under those keys even though `ReportDateRangeParams` calls them
 * `fromDate`/`toDate`, and the organization payload is typed locally to the
 * backend record (the shared `SuperAdminDashboard` type describes a
 * different shape). Nothing on this page is a hard-coded statistic:
 * totals in chart headers and the collections rate are arithmetic over the
 * API response.
 */

interface OrganizationReport {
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

const CHART_COLORS = {
  patients: '#2563eb',
  revenue: '#1d4ed8',
  outstanding: '#f59e0b',
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function toInputDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function twelveMonthRange(): { from: string; to: string } {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth() - 11, 1);
  return { from: toInputDate(start), to: toInputDate(today) };
}

function daysAgoRange(days: number): { from: string; to: string } {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1));
  return { from: toInputDate(start), to: toInputDate(today) };
}

function yearToDateRange(): { from: string; to: string } {
  const today = new Date();
  const start = new Date(today.getFullYear(), 0, 1);
  return { from: toInputDate(start), to: toInputDate(today) };
}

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

function ChartSkeleton() {
  return (
    <div className="space-y-3" aria-hidden="true">
      <div className="skeleton h-4 w-1/3 motion-reduce:animate-none" />
      <div className="skeleton h-64 w-full motion-reduce:animate-none" />
    </div>
  );
}

export default function OrganizationReports() {
  const { hasPermission } = useAuth();
  const canOrgRead = hasPermission('REPORT_ORG_READ');
  const canBranchRead = hasPermission('REPORT_BRANCH_READ');

  const initialRange = useMemo(twelveMonthRange, []);
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);

  const rangeInvalid = Boolean(fromDate && toDate && fromDate > toDate);
  const months = monthsInRange(fromDate || initialRange.from, toDate || initialRange.to);

  const organizationQuery = useQuery({
    queryKey: ['super-admin', 'reports', 'organization', fromDate, toDate],
    queryFn: async () => {
      const result = await reportsApi.organizationReport({
        from: fromDate || undefined,
        to: toDate || undefined,
      } as unknown as ReportDateRangeParams);
      return result as unknown as OrganizationReport;
    },
    enabled: canOrgRead && !rangeInvalid,
  });

  const comparisonQuery = useQuery({
    queryKey: ['super-admin', 'reports', 'branch-comparison', fromDate, toDate],
    queryFn: () =>
      reportsApi.branchComparison({
        from: fromDate || undefined,
        to: toDate || undefined,
      } as unknown as BranchComparisonParams),
    enabled: canOrgRead && !rangeInvalid,
  });

  const patientsQuery = useQuery({
    queryKey: ['super-admin', 'reports', 'patients-monthly', months],
    queryFn: () => reportsApi.patientsMonthly({ months }),
    enabled: canBranchRead && !rangeInvalid,
  });

  const revenueQuery = useQuery({
    queryKey: ['super-admin', 'reports', 'revenue-monthly', months],
    queryFn: () => reportsApi.revenueMonthly({ months }),
    enabled: canBranchRead && !rangeInvalid,
  });

  const summary = organizationQuery.data;
  const patientsSeries = (patientsQuery.data ?? []).map((point) => ({
    month: point.month,
    value: Number(point.value) || 0,
  }));
  const revenueSeries = (revenueQuery.data ?? []).map((point) => ({
    month: point.month,
    value: Number(point.value) || 0,
  }));
  const comparisonRows = comparisonQuery.data ?? [];

  const patientsTotal = patientsSeries.reduce((total, point) => total + point.value, 0);
  const revenueTotal = revenueSeries.reduce((total, point) => total + point.value, 0);

  function applyRange(range: { from: string; to: string }) {
    setFromDate(range.from);
    setToDate(range.to);
  }

  function exportComparisonCsv() {
    if (comparisonRows.length === 0) return;
    downloadCsv(
      'branch-comparison.csv',
      buildCsv(comparisonRows, [
        { label: 'Branch', value: (row) => row.branchName },
        { label: 'Patients', value: (row) => row.patients },
        { label: 'Appointments', value: (row) => row.appointments },
        { label: 'Revenue collected', value: (row) => row.revenue },
        { label: 'Outstanding', value: (row) => row.outstanding ?? '' },
      ]),
    );
  }

  const comparisonColumns: DataTableColumn<BranchComparisonRow>[] = [
    {
      key: 'branchName',
      header: 'Branch',
      render: (row) => <span className="font-medium text-slate-900">{row.branchName}</span>,
    },
    {
      key: 'patients',
      header: 'Patients',
      render: (row) => (
        <span className="tabular-nums text-slate-700">{formatNumber(row.patients)}</span>
      ),
    },
    {
      key: 'appointments',
      header: 'Appointments',
      render: (row) => (
        <span className="tabular-nums text-slate-700">{formatNumber(row.appointments)}</span>
      ),
    },
    {
      key: 'revenue',
      header: 'Collected',
      render: (row) => (
        <span className="tabular-nums text-slate-700">{formatCurrency(row.revenue)}</span>
      ),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      render: (row) => (
        <span className="tabular-nums text-slate-700">
          {row.outstanding == null ? '—' : formatCurrency(row.outstanding)}
        </span>
      ),
    },
    {
      key: 'collectionRate',
      header: 'Collections rate',
      render: (row) => {
        const collected = Number(row.revenue) || 0;
        const outstanding = Number(row.outstanding ?? 0) || 0;
        const denominator = collected + outstanding;
        return (
          <span className="tabular-nums text-slate-700">
            {denominator > 0 ? formatPercent(collected / denominator) : '—'}
          </span>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organization reports"
        description="Branch and organization rollups for the selected period, read live from the reports API."
        breadcrumb={[{ label: 'Administration', to: '/admin' }, { label: 'Reports' }]}
        actions={
          canOrgRead ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={exportComparisonCsv}
              disabled={comparisonRows.length === 0 || comparisonQuery.isLoading}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export branches CSV
            </button>
          ) : null
        }
      />

      <FilterPanel
        onReset={() => applyRange(twelveMonthRange())}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormInput
            label="From"
            type="date"
            value={fromDate}
            max={toDate || undefined}
            onChange={(event) => setFromDate(event.target.value)}
          />
          <FormInput
            label="To"
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(event) => setToDate(event.target.value)}
          />
          <div className="flex flex-wrap items-end gap-2 pb-0.5">
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => applyRange(daysAgoRange(30))}
            >
              Last 30 days
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => applyRange(daysAgoRange(90))}
            >
              Last 90 days
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => applyRange(twelveMonthRange())}
            >
              Last 12 months
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => applyRange(yearToDateRange())}
            >
              Year to date
            </button>
          </div>
          <p className="flex items-end pb-1 text-xs text-slate-500" aria-live="polite">
            {rangeInvalid
              ? 'The start date must be on or before the end date.'
              : `Showing ${formatDate(fromDate)} – ${formatDate(toDate)}`}
          </p>
        </div>
      </FilterPanel>

      {rangeInvalid ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          The selected range is invalid — “From” is after “To”. Adjust the dates to load
          the report.
        </p>
      ) : null}

      {!canOrgRead && !canBranchRead ? (
        <div className="card">
          <EmptyState
            title="Report access required"
            description="Your account does not carry the REPORT_ORG_READ or REPORT_BRANCH_READ permission."
          />
        </div>
      ) : (
        <>
          {canOrgRead ? (
            organizationQuery.isError ? (
              <div className="card">
                <ErrorState
                  title="Could not load the organization summary"
                  message={extractErrorMessage(organizationQuery.error)}
                  onRetry={() => organizationQuery.refetch()}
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
                  loading={organizationQuery.isLoading}
                />
                <DashboardCard
                  title="Patients"
                  value={summary ? formatNumber(summary.totalPatients) : '—'}
                  hint={summary ? `${formatNumber(summary.newPatients)} registered in range` : undefined}
                  icon={Users}
                  loading={organizationQuery.isLoading}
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
                  loading={organizationQuery.isLoading}
                />
                <DashboardCard
                  title="Staff"
                  value={summary ? formatNumber(summary.totalStaff) : '—'}
                  hint={summary ? `${formatNumber(summary.totalLabRequests)} lab requests in range` : undefined}
                  icon={UserCog}
                  loading={organizationQuery.isLoading}
                />
                <DashboardCard
                  title="Revenue collected"
                  value={summary ? formatCurrency(summary.totalRevenue) : '—'}
                  hint={summary ? `${formatCurrency(summary.totalPharmacySales)} pharmacy sales` : undefined}
                  icon={Wallet}
                  tone="success"
                  loading={organizationQuery.isLoading}
                />
                <DashboardCard
                  title="Outstanding"
                  value={summary ? formatCurrency(summary.outstandingPayments) : '—'}
                  hint="Unpaid balance on issued invoices"
                  icon={Receipt}
                  tone="warning"
                  loading={organizationQuery.isLoading}
                />
              </div>
            )
          ) : (
            <div className="card">
              <EmptyState
                title="Organization summary unavailable"
                description="Your account does not carry the REPORT_ORG_READ permission. Monthly trends within your access are shown below."
              />
            </div>
          )}

          <div className="grid gap-4 xl:grid-cols-2">
            <section className="card p-5" aria-labelledby="patients-monthly-heading">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="patients-monthly-heading" className="text-sm font-semibold text-slate-900">
                    Patients registered monthly
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    New registrations per month over the selected span ({months}{' '}
                    {months === 1 ? 'month' : 'months'}).
                  </p>
                </div>
                <span className="text-xs font-medium tabular-nums text-slate-500">
                  {patientsSeries.length > 0 ? formatNumber(patientsTotal) : '—'}
                </span>
              </div>

              <div className="mt-4">
                {!canBranchRead ? (
                  <EmptyState
                    title="Monthly trend unavailable"
                    description="Your account does not carry the REPORT_BRANCH_READ permission."
                  />
                ) : patientsQuery.isLoading ? (
                  <ChartSkeleton />
                ) : patientsQuery.isError ? (
                  <ErrorState
                    title="Patients trend unavailable"
                    message={extractErrorMessage(patientsQuery.error)}
                    onRetry={() => patientsQuery.refetch()}
                  />
                ) : patientsSeries.length === 0 ? (
                  <EmptyState
                    title="No registrations in range"
                    description="Patients registered in the selected months will appear here."
                  />
                ) : (
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={patientsSeries}
                        margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis
                          dataKey="month"
                          tickFormatter={formatMonthLabel}
                          tick={{ fontSize: 12, fill: '#64748b' }}
                          axisLine={{ stroke: '#e2e8f0' }}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          tickFormatter={(value: number) => compactNumber.format(value)}
                          tick={{ fontSize: 12, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                          width={48}
                        />
                        <Tooltip
                          formatter={(value) =>
                            formatNumber(typeof value === 'number' ? value : Number(value))
                          }
                          labelFormatter={(label) => formatMonthLabel(String(label))}
                          contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }}
                        />
                        <Bar
                          dataKey="value"
                          name="New patients"
                          fill={CHART_COLORS.patients}
                          radius={[4, 4, 0, 0]}
                          maxBarSize={40}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </section>

            <section className="card p-5" aria-labelledby="revenue-monthly-heading">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="revenue-monthly-heading" className="text-sm font-semibold text-slate-900">
                    Revenue monthly
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Collected payments per month over the selected span ({months}{' '}
                    {months === 1 ? 'month' : 'months'}).
                  </p>
                </div>
                <span className="text-xs font-medium tabular-nums text-slate-500">
                  {revenueSeries.length > 0 ? formatCurrency(revenueTotal) : '—'}
                </span>
              </div>

              <div className="mt-4">
                {!canBranchRead ? (
                  <EmptyState
                    title="Monthly trend unavailable"
                    description="Your account does not carry the REPORT_BRANCH_READ permission."
                  />
                ) : revenueQuery.isLoading ? (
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
                      <LineChart
                        data={revenueSeries}
                        margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis
                          dataKey="month"
                          tickFormatter={formatMonthLabel}
                          tick={{ fontSize: 12, fill: '#64748b' }}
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
          </div>

          {canOrgRead ? (
            <section className="card p-5" aria-labelledby="branch-comparison-chart-heading">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="branch-comparison-chart-heading"
                    className="text-sm font-semibold text-slate-900"
                  >
                    Branch comparison
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Collected revenue versus outstanding balance by branch for{' '}
                    {formatDate(fromDate)} – {formatDate(toDate)}.
                  </p>
                </div>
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
                ) : comparisonRows.length === 0 ? (
                  <EmptyState
                    title="No branch activity in range"
                    description="Once branches record activity in the selected period, the comparison appears here."
                  />
                ) : (
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={comparisonRows}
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
          ) : null}

          {canOrgRead && comparisonRows.length > 0 ? (
            <section aria-labelledby="branch-totals-heading" className="space-y-3">
              <div>
                <h2 id="branch-totals-heading" className="text-sm font-semibold text-slate-900">
                  Branch totals
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  The same branch-comparison rows in tabular form for the selected period.
                </p>
              </div>
              <DataTable<BranchComparisonRow>
                columns={comparisonColumns}
                data={comparisonRows}
                rowKey={(row) => row.branchId}
                loading={comparisonQuery.isLoading}
                error={
                  comparisonQuery.isError ? extractErrorMessage(comparisonQuery.error) : null
                }
                onRetry={() => comparisonQuery.refetch()}
                emptyMessage="No branch rows"
                emptyDescription="Branch activity in the selected period will be listed here."
              />
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
