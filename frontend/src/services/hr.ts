import { API_V1, get, patch, post, put } from '@/api/client';
import type {
  AttendanceBulkResult,
  AttendanceDto,
  AttendanceListParams,
  AttendanceRequest,
  BulkAttendanceRequest,
  EmployeeDto,
  EmployeeListParams,
  EmployeeRequest,
  EmployeeStatusRequest,
  EmployeeView,
  HrSummary,
  HrSummaryParams,
  LeaveDecisionRequest,
  LeaveListParams,
  LeaveRequestDto,
  LeaveRequestInput,
  PageResponse,
} from '@/types/domain';

const HR = `${API_V1}/hr`;
const EMPLOYEES = `${HR}/employees`;
const ATTENDANCE = `${HR}/attendance`;
const LEAVES = `${HR}/leaves`;

/** `/api/v1/hr/employees`. Reads return the sealed `EmployeeView` union. */
export function listEmployees(
  params: EmployeeListParams = {},
): Promise<PageResponse<EmployeeDto>> {
  return get<PageResponse<EmployeeDto>>(EMPLOYEES, { params });
}

export function getEmployee(id: number): Promise<EmployeeView> {
  return get<EmployeeView>(`${EMPLOYEES}/${id}`);
}

export function createEmployee(body: EmployeeRequest): Promise<EmployeeView> {
  return post<EmployeeView>(EMPLOYEES, body);
}

export function updateEmployee(id: number, body: EmployeeRequest): Promise<EmployeeView> {
  return put<EmployeeView>(`${EMPLOYEES}/${id}`, body);
}

export function setEmployeeStatus(
  id: number,
  body: EmployeeStatusRequest,
): Promise<EmployeeView> {
  return patch<EmployeeView>(`${EMPLOYEES}/${id}/status`, body);
}

/** `/api/v1/hr/attendance`. */
export function listAttendance(
  params: AttendanceListParams = {},
): Promise<PageResponse<AttendanceDto>> {
  return get<PageResponse<AttendanceDto>>(ATTENDANCE, { params });
}

export function recordAttendance(body: AttendanceRequest): Promise<AttendanceDto> {
  return post<AttendanceDto>(ATTENDANCE, body);
}

/** Returns `{ created, skipped, records }`, not a bare array. */
export function bulkAttendance(body: BulkAttendanceRequest): Promise<AttendanceBulkResult> {
  return post<AttendanceBulkResult>(`${ATTENDANCE}/bulk`, body);
}

/** `/api/v1/hr/leaves`. */
export function listLeaves(params: LeaveListParams = {}): Promise<PageResponse<LeaveRequestDto>> {
  return get<PageResponse<LeaveRequestDto>>(LEAVES, { params });
}

export function createLeave(body: LeaveRequestInput): Promise<LeaveRequestDto> {
  return post<LeaveRequestDto>(LEAVES, body);
}

/** Decision bodies are `{ note? }` only — no status field. */
export function approveLeave(
  id: number,
  body: LeaveDecisionRequest = {},
): Promise<LeaveRequestDto> {
  return post<LeaveRequestDto>(`${LEAVES}/${id}/approve`, body);
}

export function rejectLeave(
  id: number,
  body: LeaveDecisionRequest = {},
): Promise<LeaveRequestDto> {
  return post<LeaveRequestDto>(`${LEAVES}/${id}/reject`, body);
}

/** `POST /hr/leaves/{id}/cancel` accepts no body. */
export function cancelLeave(id: number): Promise<LeaveRequestDto> {
  return post<LeaveRequestDto>(`${LEAVES}/${id}/cancel`);
}

/** `GET /hr/summary?branchId=` — EmployeeController, summary only. */
export function hrSummary(params: HrSummaryParams = {}): Promise<HrSummary> {
  return get<HrSummary>(`${HR}/summary`, { params });
}

export const hrApi = {
  listEmployees,
  getEmployee,
  createEmployee,
  updateEmployee,
  setEmployeeStatus,
  listAttendance,
  recordAttendance,
  bulkAttendance,
  listLeaves,
  createLeave,
  approveLeave,
  rejectLeave,
  cancelLeave,
  hrSummary,
};
