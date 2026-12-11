import { API_V1, http } from '@/api/client';
import type { PageResponse } from '@/types/api';
import type {
  Attendance,
  BulkAttendanceResult,
  DepartmentOption,
  Employee,
  EmployeeRequest,
  HrSummary,
  Leave,
} from './types';

const HR = `${API_V1}/hr`;
const EMPLOYEES = `${HR}/employees`;
const ATTENDANCE = `${HR}/attendance`;
const LEAVES = `${HR}/leaves`;

type QueryValue = string | number | undefined;

function params(source: Record<string, QueryValue>): Record<string, string | number> {
  const cleaned: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === '') continue;
    cleaned[key] = value;
  }
  return cleaned;
}

export interface EmployeeQuery {
  branchId?: number;
  status?: string;
  search?: string;
  page: number;
  size: number;
}

export interface LeaveQuery {
  branchId?: number;
  status?: string;
  employeeId?: number;
  page: number;
  size: number;
}

export interface AttendanceQuery {
  branchId?: number;
  date?: string;
  employeeId?: number;
  page: number;
  size: number;
}

export function listEmployees(query: EmployeeQuery): Promise<PageResponse<Employee>> {
  return http.get<PageResponse<Employee>>(EMPLOYEES, {
    params: params({
      branchId: query.branchId,
      status: query.status,
      search: query.search,
      page: query.page,
      size: query.size,
    }),
  });
}

export function getEmployee(id: number): Promise<Employee> {
  return http.get<Employee>(`${EMPLOYEES}/${id}`);
}

export function createEmployee(body: EmployeeRequest): Promise<Employee> {
  return http.post<Employee>(EMPLOYEES, body);
}

export function updateEmployee(id: number, body: EmployeeRequest): Promise<Employee> {
  return http.put<Employee>(`${EMPLOYEES}/${id}`, body);
}

export function setEmployeeStatus(id: number, status: string): Promise<Employee> {
  return http.patch<Employee>(`${EMPLOYEES}/${id}/status`, { status });
}

export function listLeaves(query: LeaveQuery): Promise<PageResponse<Leave>> {
  return http.get<PageResponse<Leave>>(LEAVES, {
    params: params({
      branchId: query.branchId,
      status: query.status,
      employeeId: query.employeeId,
      page: query.page,
      size: query.size,
    }),
  });
}

export function createLeave(body: {
  employeeId: number;
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string;
}): Promise<Leave> {
  return http.post<Leave>(LEAVES, body);
}

export function decideLeave(
  id: number,
  decision: 'approve' | 'reject',
  note: string,
): Promise<Leave> {
  return http.post<Leave>(`${LEAVES}/${id}/${decision}`, { note: note.trim() || undefined });
}

export function cancelLeave(id: number): Promise<Leave> {
  return http.post<Leave>(`${LEAVES}/${id}/cancel`);
}

export function getHrSummary(branchId?: number): Promise<HrSummary> {
  return http.get<HrSummary>(`${HR}/summary`, { params: params({ branchId }) });
}

export function listAttendance(query: AttendanceQuery): Promise<PageResponse<Attendance>> {
  return http.get<PageResponse<Attendance>>(ATTENDANCE, {
    params: params({
      branchId: query.branchId,
      date: query.date,
      employeeId: query.employeeId,
      page: query.page,
      size: query.size,
    }),
  });
}

export function recordAttendance(body: {
  employeeId: number;
  date: string;
  status: string;
  checkIn?: string;
  checkOut?: string;
  notes?: string;
}): Promise<Attendance> {
  return http.post<Attendance>(ATTENDANCE, body);
}

/**
 * `POST /hr/attendance/bulk` — the server contract carries the date on every
 * record, so the page builds `{ records: [{ employeeId, date, … }] }` here.
 */
export function recordBulkAttendance(
  date: string,
  records: Array<{
    employeeId: number;
    status: string;
    checkIn?: string;
    checkOut?: string;
    notes?: string;
  }>,
): Promise<BulkAttendanceResult> {
  return http.post<BulkAttendanceResult>(`${ATTENDANCE}/bulk`, {
    records: records.map((record) => ({ ...record, date })),
  });
}

export function listEmployeeAttendance(
  employeeId: number,
  range: { from?: string; to?: string } = {},
): Promise<Attendance[]> {
  return http.get<Attendance[]>(`${EMPLOYEES}/${employeeId}/attendance`, {
    params: params({ from: range.from, to: range.to }),
  });
}

/** Branch departments for the employee form. */
export function listDepartments(branchId: number): Promise<PageResponse<DepartmentOption>> {
  return http.get<PageResponse<DepartmentOption>>(`${API_V1}/departments`, {
    params: params({ branchId, page: 0, size: 100, active: 'true' }),
  });
}
