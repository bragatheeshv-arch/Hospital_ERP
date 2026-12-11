/**
 * HR page contracts.
 *
 * Mirrors `com.medicalerp.hr.dto.HrDtos`. The employee list shape deliberately
 * has no salary unless the caller holds `SALARY_READ`; `salary` is optional for
 * exactly that reason.
 */

export type EmploymentStatus = 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'TERMINATED';

export type LeaveType = 'ANNUAL' | 'SICK' | 'UNPAID' | 'MATERNITY' | 'OTHER';

export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'HALF_DAY' | 'LEAVE' | 'HOLIDAY';

export type Money = number | string;

export interface Employee {
  id: number;
  employeeNumber: string;
  organizationId?: number | null;
  branchId: number;
  branchName?: string | null;
  userId?: number | null;
  fullName: string;
  gender?: string | null;
  dateOfBirth?: string | null;
  phone?: string | null;
  email?: string | null;
  departmentId?: number | null;
  departmentName?: string | null;
  designation: string;
  employmentStatus: EmploymentStatus | string;
  joiningDate: string;
  salary?: Money | null;
  active?: boolean;
}

export interface EmployeeRequest {
  branchId: number;
  fullName: string;
  email?: string;
  phone?: string;
  gender?: string;
  dateOfBirth?: string;
  departmentId?: number;
  designation?: string;
  employmentStatus?: string;
  joiningDate: string;
  salary?: string;
  active?: boolean;
}

export interface Leave {
  id: number;
  employeeId: number;
  employeeNumber?: string | null;
  employeeName: string;
  leaveType: LeaveType | string;
  startDate: string;
  endDate: string;
  days: number;
  reason?: string | null;
  status: LeaveStatus | string;
  decidedBy?: number | string | null;
  decidedByName?: string | null;
  decidedAt?: string | null;
  decisionNote?: string | null;
  decisionNotes?: string | null;
}

export interface Attendance {
  id: number;
  employeeId: number;
  employeeNumber?: string | null;
  employeeName?: string | null;
  attendanceDate?: string;
  date?: string;
  checkIn?: string | null;
  checkOut?: string | null;
  status: AttendanceStatus | string;
  notes?: string | null;
}

export interface HrSummary {
  branchId?: number;
  date?: string | null;
  headcount?: number;
  headcountByStatus?: Record<string, number>;
  presentToday?: number;
  pendingLeaves?: number;
  totalEmployees?: number;
  activeEmployees?: number;
  absentToday?: number;
  onLeaveToday?: number;
  attendanceRate?: number;
}

export interface BulkAttendanceResult {
  created: number;
  skipped: number;
  records: Attendance[];
}

export interface DepartmentOption {
  id: number;
  name: string;
  kind?: string;
}

export const EMPLOYMENT_STATUS_OPTIONS: Array<{ value: EmploymentStatus; label: string }> = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'ON_LEAVE', label: 'On leave' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'TERMINATED', label: 'Terminated' },
];

export const LEAVE_TYPE_OPTIONS: Array<{ value: LeaveType; label: string }> = [
  { value: 'ANNUAL', label: 'Annual' },
  { value: 'SICK', label: 'Sick' },
  { value: 'UNPAID', label: 'Unpaid' },
  { value: 'MATERNITY', label: 'Maternity' },
  { value: 'OTHER', label: 'Other' },
];

export const LEAVE_STATUS_OPTIONS: Array<{ value: LeaveStatus; label: string }> = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export const ATTENDANCE_STATUS_OPTIONS: Array<{ value: AttendanceStatus; label: string }> = [
  { value: 'PRESENT', label: 'Present' },
  { value: 'ABSENT', label: 'Absent' },
  { value: 'LATE', label: 'Late' },
  { value: 'HALF_DAY', label: 'Half day' },
  { value: 'LEAVE', label: 'Leave' },
  { value: 'HOLIDAY', label: 'Holiday' },
];

export const GENDER_OPTIONS = [
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'OTHER', label: 'Other' },
];

/** Inclusive calendar-day count, display only — the server owns `days`. */
export function leaveDayCount(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

export function attendanceDate(record: Attendance): string {
  return record.attendanceDate ?? record.date ?? '';
}

export function isActiveEmployee(employee: Employee): boolean {
  return employee.active !== false && employee.employmentStatus === 'ACTIVE';
}
