/**
 * Transport-level contracts shared by every module.
 *
 * The backend always answers with the uniform envelope
 * `{ success, data, error, timestamp }`; `src/api/client.ts` unwraps `data`
 * before returning to callers, so services expose the inner payload types.
 */

export interface ApiError {
  code: string;
  message: string;
  fieldErrors?: Record<string, string> | null;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error: ApiError | null;
  timestamp: string;
}

/** Mirror of `com.medicalerp.common.response.PageResponse`. */
export interface PageResponse<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  first: boolean;
  last: boolean;
}

/** Mirror of `com.medicalerp.auth.dto.UserSessionDto`. */
export interface UserSession {
  id: number;
  email: string;
  fullName: string;
  designation?: string | null;
  organizationId?: number | null;
  organizationName?: string | null;
  homeBranchId?: number | null;
  branchIds: number[];
  roles: string[];
  permissions: string[];
  mustChangePassword: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
}

/** Mirror of `com.medicalerp.auth.dto.LoginResponse`. */
export interface LoginResponse {
  accessToken: string;
  tokenType: string;
  expiresInSeconds: number;
  user: UserSession;
}

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

/* ------------------------------------------------------------------ */
/* Canonical role codes (`RoleCodes`)                                  */
/* ------------------------------------------------------------------ */

export type RoleCode =
  | 'SUPER_ADMIN'
  | 'ORGANIZATION_ADMIN'
  | 'BRANCH_ADMIN'
  | 'DOCTOR'
  | 'RECEPTIONIST'
  | 'LAB_MANAGER'
  | 'LAB_TECHNICIAN'
  | 'PHARMACIST'
  | 'INVENTORY_MANAGER'
  | 'ACCOUNTANT'
  | 'HR_MANAGER'
  | 'NURSE';

/* ------------------------------------------------------------------ */
/* Canonical permission codes (`Permissions`)                          */
/* ------------------------------------------------------------------ */

export type PermissionCode =
  | 'ORG_READ'
  | 'ORG_WRITE'
  | 'BRANCH_READ'
  | 'BRANCH_WRITE'
  | 'DEPARTMENT_READ'
  | 'DEPARTMENT_WRITE'
  | 'USER_READ'
  | 'USER_WRITE'
  | 'ROLE_READ'
  | 'ROLE_WRITE'
  | 'PATIENT_READ'
  | 'PATIENT_WRITE'
  | 'PATIENT_READ_ORG_WIDE'
  | 'APPOINTMENT_READ'
  | 'APPOINTMENT_WRITE'
  | 'DOCTOR_READ'
  | 'DOCTOR_WRITE'
  | 'CONSULTATION_READ'
  | 'CONSULTATION_WRITE'
  | 'LAB_READ'
  | 'LAB_WRITE'
  | 'LAB_VERIFY'
  | 'LAB_RELEASE'
  | 'PHARMACY_READ'
  | 'PHARMACY_WRITE'
  | 'PHARMACY_DISPENSE'
  | 'INVENTORY_READ'
  | 'INVENTORY_WRITE'
  | 'INVENTORY_APPROVE'
  | 'BILLING_READ'
  | 'BILLING_WRITE'
  | 'BILLING_DISCOUNT'
  | 'BILLING_REFUND'
  | 'FINANCE_REPORT_READ'
  | 'HR_READ'
  | 'HR_WRITE'
  | 'HR_APPROVE'
  | 'SALARY_READ'
  | 'REPORT_BRANCH_READ'
  | 'REPORT_ORG_READ'
  | 'NOTIFICATION_READ'
  | 'AUDIT_READ'
  | 'DOCUMENT_READ'
  | 'DOCUMENT_WRITE'
  | 'SETTINGS_READ'
  | 'SETTINGS_WRITE';

/* ------------------------------------------------------------------ */
/* Shared status vocabularies                                          */
/* ------------------------------------------------------------------ */

/** Mirrors `appointment.entity.AppointmentStatus`. */
export type AppointmentStatus =
  | 'SCHEDULED'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW';

/** Mirrors `laboratory.entity.LabStatus` — middle state is PROCESSING. */
export type LabStatus =
  | 'REQUESTED'
  | 'SAMPLE_COLLECTED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'VERIFIED'
  | 'RELEASED'
  | 'CANCELLED';

/** Mirrors `laboratory.entity.LabItemFlag`. */
export type LabItemFlag = 'NORMAL' | 'HIGH' | 'LOW' | 'CRITICAL';

/** Mirrors `billing.entity.InvoiceStatus` — no DRAFT/ISSUED/OVERDUE states exist. */
export type InvoiceStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'REFUNDED' | 'CANCELLED';

/** Mirrors `billing.entity.InvoiceItemType`. */
export type InvoiceItemType = 'CONSULTATION' | 'LABORATORY' | 'PHARMACY' | 'PROCEDURE' | 'OTHER';

/** Kept for import compat; `PaymentResponse` carries no status field. */
export type PaymentStatus = 'PENDING' | 'COMPLETED' | 'FAILED' | 'REFUNDED' | 'CANCELLED';

/** Mirrors `billing.entity.PaymentMethod`. */
export type PaymentMethod = 'CASH' | 'CARD' | 'UPI' | 'BANK_TRANSFER' | 'OTHER';

/** Mirrors `hr.entity.LeaveStatus`. */
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

/** Mirrors `hr.entity.LeaveType`. */
export type LeaveType = 'ANNUAL' | 'SICK' | 'UNPAID' | 'MATERNITY' | 'OTHER';

/** Mirrors `hr.entity.EmploymentStatus`. */
export type EmploymentStatus = 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'TERMINATED';

/** Mirrors `hr.entity.AttendanceStatus`. */
export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'HALF_DAY' | 'LEAVE' | 'HOLIDAY';

/** Mirrors `consultation.entity.ConsultationStatus`. */
export type ConsultationStatus = 'DRAFT' | 'FINALIZED' | 'AMENDED';

/** Mirrors `consultation.entity.PrescriptionStatus`. */
export type PrescriptionStatus = 'DRAFT' | 'ISSUED' | 'DISPENSED' | 'PARTIALLY_DISPENSED' | 'CANCELLED';

/** Mirrors `inventory.entity.MovementType`. */
export type MovementType =
  | 'PURCHASE_RECEIPT'
  | 'DISPENSING'
  | 'ADJUSTMENT'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'RETURN';

/** Mirrors `inventory.entity.PurchaseOrderStatus`. */
export type PurchaseOrderStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'RECEIVED' | 'CANCELLED';

/** Mirrors `inventory.entity.TransferStatus`. */
export type TransferStatus = 'REQUESTED' | 'APPROVED' | 'DISPATCHED' | 'RECEIVED' | 'REJECTED' | 'CANCELLED';

/** Mirrors `notification.entity.NotificationType`. */
export type NotificationType =
  | 'APPOINTMENT_BOOKED'
  | 'APPOINTMENT_CANCELLED'
  | 'APPOINTMENT_RESCHEDULED'
  | 'LAB_REQUEST_CREATED'
  | 'LAB_RESULT_RELEASED'
  | 'PRESCRIPTION_CREATED'
  | 'LOW_STOCK'
  | 'EXPIRY_WARNING'
  | 'PURCHASE_REQUEST'
  | 'STOCK_TRANSFER_REQUEST'
  | 'PAYMENT_RECORDED'
  | 'PENDING_APPROVAL'
  | 'SYSTEM';

export type SortDirection = 'asc' | 'desc';

export type Nullable<T> = T | null;
