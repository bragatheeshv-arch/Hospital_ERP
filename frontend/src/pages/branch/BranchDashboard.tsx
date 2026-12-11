import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  FlaskConical,
  PackageX,
  Receipt,
  RefreshCw,
  Stethoscope,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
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
import { useAuth } from '@/context/AuthContext';
import { BranchSelector } from '@/components/BranchSelector';
import { DashboardCard } from '@/components/DashboardCard';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import { todayAppointments } from '@/services/appointments';
import { appointmentStatusReport, branchReport, revenueMonthly } from '@/services/reports';
import { formatClockTime, formatCurrency, formatDate, humanize } from '@/utils/format';
import type { MonthlyReportParams } from '@/types/domain';

/**
 * Backend response shape of `GET /api/v1/reports/branch`
 * (`com.medicalerp.report.dto.ReportDtos.BranchDashboardDto`). Every figure
 * is a server-side aggregate; no values are hardcoded on this page.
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

const STATUS_COLORS: Record<string, string> = {
  SCHEDULED: '#3b82f6',
  CONFIRMED: '#6366f1',
  CHECKED_IN: '#0ea5e9',
  IN_PROGRESS: '#f59e0b',
  COMPLETED: '#10b981',
  CANCELLED: '#94a3b8',
  NO_SHOW: '#ef4444',
};

const FALLBACK_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#0ea5e9', '#64748b'];

export default function BranchDashboard() {
  const { currentBranchId } = useAuth();
  const [refreshing, setRefreshing] = useState(false);

  const summaryQuery = useQuery({
    queryKey: ['branch-dashboard', currentBranchId],
    queryFn: () =>
      branchReport({ branchId: currentBranchId ?? undefined }) as unknown as Promise<BranchDashboardDto>,
    enabled: currentBranchId !== null,
  });

  const statusQuery = useQuery({
    queryKey: ['appointment-status', currentBranchId],
    queryFn: () => appointmentStatusReport({ branchId: currentBranchId ?? undefined }),
    enabled: currentBranchId !== null,
  });

  const revenueQuery = useQuery({
    queryKey: ['revenue-monthly', currentBranchId],
    queryFn: () => {
      const params: MonthlyReportParams & { months?: number } = {
        branchId: currentBranchId ?? undefined,
        months: 12,
      };
      return revenueMonthly(params);
    },
    enabled: currentBranchId !== null,
  });

  // Backend `/appointments/today` returns a bare list, not a PageResponse.
  const scheduleQuery = useQuery({
    queryKey: ['appointments-today', currentBranchId],
    queryFn: () => todayAppointments(currentBranchId ?? undefined),
    enabled: currentBranchId !== null,
  });

  const summary = summaryQuery.data;
  const isSummaryLoading = summaryQuery.isLoading;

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

  const revenueData = revenueQuery.data ?? [];
  const schedule = useMemo(
    () =>
      [...(scheduleQuery.data ?? [])].sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [scheduleQuery.data],
  );

  async function refreshAll() {
    setRefreshing(true);
    try {
      await Promise.all([
        summaryQuery.refetch(),
        statusQuery.refetch(),
        revenueQuery.refetch(),
        scheduleQuery.refetch(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }

  if (currentBranchId === null) {
    return (
      <div className="space-y-6">
        <PageHeader title="Branch dashboard" description="Operational snapshot for the selected branch." />
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-card">
          <BranchSelector />
        </div>
        <EmptyState
          title="No branch selected"
          description="Pick a branch to load its appointments, patients, stock and billing snapshot."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Branch dashboard"
        description="Live operational snapshot for the selected branch."
        actions={
          <div className="flex items-center gap-3">
            <BranchSelector />
            <button
              type="button"
              onClick={refreshAll}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw className={refreshing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
              Refresh
            </button>
          </div>
        }
      />

      {summaryQuery.isError ? (
        <ErrorState error={summaryQuery.error} onRetry={() => summaryQuery.refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <DashboardCard
              title="Today's appointments"
              value={summary?.todaysAppointments ?? '—'}
              icon={<CalendarDays className="h-5 w-5" />}
              loading={isSummaryLoading}
            />
            <DashboardCard
              title="Total patients"
              value={summary?.totalPatients ?? '—'}
              icon={<Users className="h-5 w-5" />}
              loading={isSummaryLoading}
            />
            <DashboardCard
              title="New patients"
              value={summary?.newPatients ?? '—'}
              icon={<UserPlus className="h-5 w-5" />}
              loading={isSummaryLoading}
            />
            <DashboardCard
              title="Pending consultations"
              value={summary?.pendingConsultations ?? '—'}
              icon={<Stethoscope className="h-5 w-5" />}
              loading={isSummaryLoading}
            />
            <DashboardCard
              title="Pending lab tests"
              value={summary?.pendingLabTests ?? '—'}
              icon={<FlaskConical className="h-5 w-5" />}
              loading={isSummaryLoading}
            />
            <DashboardCard
              title="Low stock items"
              value={summary?.lowStockCount ?? '—'}
              icon={<PackageX className="h-5 w-5" />}
              loading={isSummaryLoading}
            />
            <DashboardCard
              title="Expiring products"
              value={summary?.expiringProducts ?? '—'}
              icon={<AlertTriangle className="h-5 w-5" />}
              loading={isSummaryLoading}
            />
            <DashboardCard
              title="Today's billing"
              value={summary ? formatCurrency(summary.todaysBilling) : '—'}
              icon={<Receipt className="h-5 w-5" />}
              loading={isSummaryLoading}
            />
            <DashboardCard
              title="Pending payments"
              value={summary ? formatCurrency(summary.pendingPayments) : '—'}
              icon={<Wallet className="h-5 w-5" />}
              loading={isSummaryLoading}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-card">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Appointment status</h2>
                <span className="text-xs text-slate-500">All time</span>
              </div>
              {statusQuery.isLoading ? (
                <div className="h-72 animate-pulse rounded-lg bg-slate-100" />
              ) : statusQuery.isError ? (
                <ErrorState error={statusQuery.error} onRetry={() => statusQuery.refetch()} />
              ) : statusData.length === 0 ? (
                <EmptyState title="No appointment data" description="Status counts appear once appointments are booked." />
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={60}
                        outerRadius={95}
                        paddingAngle={2}
                      >
                        {statusData.map((entry) => (
                          <Cell key={entry.status} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: number) => [value, 'Appointments']}
                        contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }}
                      />
                      <Legend iconType="circle" formatter={(value) => <span className="text-xs text-slate-600">{value}</span>} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-card">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Revenue trend</h2>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <TrendingUp className="h-3.5 w-3.5" /> Last 12 months
                </span>
              </div>
              {revenueQuery.isLoading ? (
                <div className="h-72 animate-pulse rounded-lg bg-slate-100" />
              ) : revenueQuery.isError ? (
                <ErrorState error={revenueQuery.error} onRetry={() => revenueQuery.refetch()} />
              ) : revenueData.length === 0 ? (
                <EmptyState title="No revenue recorded" description="Monthly revenue appears after the first invoice is issued." />
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={revenueData} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        width={72}
                        tickFormatter={(value: number) => formatCurrency(value)}
                      />
                      <Tooltip
                        formatter={(value: number) => [formatCurrency(value), 'Revenue']}
                        contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="value"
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

          <div className="grid grid-cols-1 gap-6">
            <section className="rounded-xl border border-slate-200 bg-white shadow-card">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <div className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-brand-600" />
                  <h2 className="text-sm font-semibold text-slate-900">Today's schedule</h2>
                </div>
                <Link to="/branch/appointments" className="text-xs font-medium text-brand-600 hover:text-brand-700">
                  View all
                </Link>
              </div>
              {scheduleQuery.isLoading ? (
                <div className="space-y-3 p-5">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <div key={index} className="h-12 animate-pulse rounded-lg bg-slate-100" />
                  ))}
                </div>
              ) : scheduleQuery.isError ? (
                <div className="p-5">
                  <ErrorState error={scheduleQuery.error} onRetry={() => scheduleQuery.refetch()} />
                </div>
              ) : schedule.length === 0 ? (
                <div className="p-5">
                  <EmptyState title="Nothing scheduled today" description="Booked appointments will show up here." />
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {schedule.slice(0, 8).map((appointment) => (
                    <li key={appointment.id} className="flex items-center gap-3 px-5 py-3">
                      <span className="w-16 shrink-0 text-xs font-semibold text-slate-700">
                        {formatClockTime(appointment.startTime)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">{appointment.patientName}</p>
                        <p className="truncate text-xs text-slate-500">
                          {appointment.doctorName}
                          {appointment.departmentName ? ` · ${appointment.departmentName}` : ''}
                        </p>
                      </div>
                      <StatusBadge status={appointment.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

          </div>

          <p className="text-xs text-slate-500">
            Snapshot generated {formatDate(new Date(), 'MMM d, yyyy')} for branch #{currentBranchId}.
          </p>
        </>
      )}
    </div>
  );
}
