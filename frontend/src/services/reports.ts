import { API_V1, get } from '@/api/client';
import type {
  AppointmentStatusCount,
  AuditSummary,
  BranchComparisonParams,
  BranchComparisonRow,
  BranchDashboard,
  DepartmentActivityRow,
  FinancialSummary,
  MonthlyPoint,
  MonthlyReportParams,
  ReportDateRangeParams,
  SuperAdminDashboard,
} from '@/types/domain';

const REPORTS = `${API_V1}/reports`;

/** `/api/v1/reports` — read-only aggregates; no writes. Query keys are `from`/`to`. */
export function organizationReport(
  params: ReportDateRangeParams = {},
): Promise<SuperAdminDashboard> {
  return get<SuperAdminDashboard>(`${REPORTS}/organization`, { params });
}

export function branchReport(params: ReportDateRangeParams = {}): Promise<BranchDashboard> {
  return get<BranchDashboard>(`${REPORTS}/branch`, { params });
}

export function branchComparison(
  params: BranchComparisonParams = {},
): Promise<BranchComparisonRow[]> {
  return get<BranchComparisonRow[]>(`${REPORTS}/branch-comparison`, { params });
}

/** Monthly series take `branchId` + `months`, not a date range. */
export function patientsMonthly(params: MonthlyReportParams = {}): Promise<MonthlyPoint[]> {
  return get<MonthlyPoint[]>(`${REPORTS}/patients-monthly`, { params });
}

export function revenueMonthly(params: MonthlyReportParams = {}): Promise<MonthlyPoint[]> {
  return get<MonthlyPoint[]>(`${REPORTS}/revenue-monthly`, { params });
}

export function appointmentStatusReport(
  params: ReportDateRangeParams = {},
): Promise<AppointmentStatusCount[]> {
  return get<AppointmentStatusCount[]>(`${REPORTS}/appointment-status`, { params });
}

export function departmentActivity(
  params: ReportDateRangeParams = {},
): Promise<DepartmentActivityRow[]> {
  return get<DepartmentActivityRow[]>(`${REPORTS}/department-activity`, { params });
}

export function financialReport(params: ReportDateRangeParams = {}): Promise<FinancialSummary> {
  return get<FinancialSummary>(`${REPORTS}/financial`, { params });
}

/** Bare list of `{ action, count }` rows, not a summary object. */
export function auditSummary(params: ReportDateRangeParams = {}): Promise<AuditSummary[]> {
  return get<AuditSummary[]>(`${REPORTS}/audit-summary`, { params });
}

export const reportsApi = {
  organizationReport,
  branchReport,
  branchComparison,
  patientsMonthly,
  revenueMonthly,
  appointmentStatusReport,
  departmentActivity,
  financialReport,
  auditSummary,
};
