/**
 * Domain DTOs used by `src/services/*` and the page modules.
 *
 * Field names mirror the Java records produced by the backend lanes. All
 * timestamps are ISO-8601 strings (UTC) and money values are JSON numbers
 * backed by `BigDecimal(12,2)`.
 */

import type {
  AppointmentStatus,
  InvoiceStatus,
  LabStatus,
  LeaveStatus,
  NotificationType,
  PaymentMethod,
} from './api';

export type ID = number;

/** Query string shared by every paginated list endpoint. */
export interface PageQuery {
  /** Zero-based page index — matches `PageResponse.page`. */
  page?: number;
  size?: number;
  /** e.g. `createdAt,desc`. */
  sort?: string;
  search?: string;
}

export interface AuditTrail {
  createdAt?: string;
  updatedAt?: string;
}

/* ------------------------------------------------------------------ */
/* Organizations                                                       */
/* ------------------------------------------------------------------ */

export interface OrganizationDto extends AuditTrail {
  id: ID;
  name: string;
  code: string;
  legalName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
  currency: string;
  timezone: string;
  active: boolean;
}

export interface OrganizationRequest {
  name: string;
  code: string;
  legalName?: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  currency?: string;
  timezone?: string;
  active?: boolean;
}

/* ------------------------------------------------------------------ */
/* Branches & departments                                              */
/* ------------------------------------------------------------------ */

export interface BranchDto extends AuditTrail {
  id: ID;
  organizationId: ID;
  organizationName?: string | null;
  name: string;
  code: string;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  contactNumber?: string | null;
  email?: string | null;
  timezone: string;
  active: boolean;
}

/** Mirrors `BranchDtos.CreateBranchRequest` (update drops `code`). */
export interface BranchRequest {
  name: string;
  code: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  contactNumber?: string;
  email?: string;
  timezone?: string;
  organizationId?: ID;
}

/** Mirrors `BranchDtos.BranchSummaryDto` — the `/branches/accessible` shape. */
export interface BranchSummaryDto {
  id: ID;
  name: string;
  code: string;
  city?: string | null;
  active: boolean;
}

/** Mirrors `BranchDtos.BranchStatusRequest`. */
export interface BranchStatusRequest {
  active: boolean;
}

/** Mirrors `DepartmentDtos.DepartmentDto`. */
export interface DepartmentDto extends AuditTrail {
  id: ID;
  branchId: ID;
  branchName?: string | null;
  name: string;
  code: string;
  kind?: string | null;
  active: boolean;
}

/**
 * Mirrors `DepartmentDtos.CreateDepartmentRequest` / `UpdateDepartmentRequest`.
 * `branchId` is a path segment (`/branches/{branchId}/departments`), not a body field.
 */
export interface DepartmentRequest {
  name: string;
  code?: string;
  kind?: string;
}

/** Mirrors `DepartmentDtos.DepartmentStatusRequest`. */
export interface DepartmentStatusRequest {
  active: boolean;
}

/* ------------------------------------------------------------------ */
/* Users, roles & permissions                                          */
/* ------------------------------------------------------------------ */

/** Mirrors `UserDtos.UserDto`. */
export interface UserDto extends AuditTrail {
  id: ID;
  email: string;
  fullName: string;
  phone?: string | null;
  designation?: string | null;
  organizationId?: ID | null;
  organizationName?: string | null;
  homeBranchId?: ID | null;
  homeBranchName?: string | null;
  enabled: boolean;
  mustChangePassword: boolean;
  locked: boolean;
  lastLoginAt?: string | null;
  roles: string[];
  branchIds: ID[];
}

/** Mirrors `UserDtos.CreateUserRequest`. Roles travel as codes, not ids. */
export interface CreateUserRequest {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  designation?: string;
  homeBranchId?: ID;
  roleCodes: string[];
  branchIds?: ID[];
}

/** Mirrors `UserDtos.UpdateUserRequest`. */
export interface UpdateUserRequest {
  fullName: string;
  phone?: string;
  designation?: string;
  homeBranchId?: ID;
}

/** Mirrors `UserDtos.AssignRolesRequest` (`PUT /users/{id}/roles`). */
export interface AssignRolesRequest {
  roleCodes: string[];
}

/** Mirrors `UserDtos.AssignBranchesRequest` (`PUT /users/{id}/branches`). */
export interface AssignBranchesRequest {
  branchIds: ID[];
}

/** Mirrors `UserDtos.UserStatusRequest` (`PATCH /users/{id}/status`). */
export interface UserStatusRequest {
  enabled: boolean;
}

/** Mirrors `UserDtos.UserBranchAssignmentDto` (`GET /users/{id}/branches`). */
export interface UserBranchAssignmentDto {
  id: ID;
  branchId: ID;
  branchName?: string | null;
  branchCode?: string | null;
  assignmentRole?: string | null;
  active: boolean;
}

/** Mirrors `RoleDtos.RoleDto` — permissions are full objects, not codes. */
export interface RoleDto {
  id: ID;
  code: string;
  name: string;
  description?: string | null;
  systemRole: boolean;
  permissions: PermissionDto[];
}

/**
 * Mirrors `RoleDtos.UpdateRolePermissionsRequest` — the only role write the
 * backend accepts (`PUT /roles/{id}/permissions`). There is no create/update/delete.
 */
export interface RoleRequest {
  permissionCodes: string[];
}

export type UpdateRolePermissionsRequest = RoleRequest;

export interface PermissionDto {
  id: ID;
  code: string;
  module: string;
  description?: string | null;
}

export interface UserListParams extends PageQuery {
  role?: string;
  branchId?: ID;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

/* ------------------------------------------------------------------ */
/* Patients                                                            */
/* ------------------------------------------------------------------ */

export type Gender = 'MALE' | 'FEMALE' | 'OTHER';

/** Mirrors `PatientDtos.PatientIdentifierDto`. */
export interface PatientIdentifierDto {
  id: ID;
  branchId: ID;
  identifierType: string;
  identifierValue: string;
}

/** Mirrors `PatientDtos.IdentifierRequest`. */
export interface PatientIdentifierRequest {
  identifierType: string;
  identifierValue: string;
}

/** Mirrors `PatientDtos.PatientResponse`. */
export interface PatientDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  branchName?: string | null;
  patientNumber: string;
  fullName: string;
  dateOfBirth?: string | null;
  gender?: Gender | string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  bloodGroup?: string | null;
  allergies?: string | null;
  active: boolean;
  identifiers: PatientIdentifierDto[];
}

/** Mirrors `PatientDtos.PatientSummaryDto` — list + lookup projection. */
export interface PatientSummaryDto {
  id: ID;
  branchId: ID;
  patientNumber: string;
  fullName: string;
  dateOfBirth?: string | null;
  gender?: Gender | string | null;
  phone?: string | null;
  active: boolean;
}

/** Mirrors `PatientDtos.PatientCreateRequest`. */
export interface PatientRequest {
  branchId: ID;
  fullName: string;
  dateOfBirth?: string;
  gender?: Gender | string;
  phone?: string;
  email?: string;
  address?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  bloodGroup?: string;
  allergies?: string;
  identifiers?: PatientIdentifierRequest[];
}

/** Mirrors `PatientDtos.PatientUpdateRequest` (adds `active`). */
export interface PatientUpdateRequest extends Omit<PatientRequest, 'identifiers'> {
  active?: boolean;
  identifiers?: PatientIdentifierRequest[];
}

export interface PatientListParams extends PageQuery {
  branchId?: ID;
  active?: boolean;
}

/* ------------------------------------------------------------------ */
/* Appointments                                                        */
/* ------------------------------------------------------------------ */

/** Mirrors `AppointmentDtos.AppointmentResponse`. */
export interface AppointmentDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  patientId: ID;
  patientNumber?: string | null;
  patientName: string;
  doctorId: ID;
  doctorName: string;
  departmentId?: ID | null;
  departmentName?: string | null;
  appointmentDate: string;
  startTime: string;
  endTime?: string | null;
  status: AppointmentStatus | string;
  reason?: string | null;
  notes?: string | null;
  createdBy?: ID | null;
}

/** Mirrors `AppointmentDtos.AppointmentCreateRequest`. */
export interface AppointmentRequest {
  branchId: ID;
  patientId: ID;
  doctorId: ID;
  departmentId?: ID;
  appointmentDate: string;
  startTime: string;
  endTime?: string;
  reason?: string;
  notes?: string;
}

/** Mirrors `AppointmentDtos.AppointmentUpdateRequest` (no patient/branch). */
export interface AppointmentUpdateRequest {
  doctorId: ID;
  departmentId?: ID;
  appointmentDate: string;
  startTime: string;
  endTime?: string;
  reason?: string;
  notes?: string;
}

/** Mirrors `AppointmentDtos.AppointmentStatusRequest` — the note field is `note`. */
export interface AppointmentStatusRequest {
  status: AppointmentStatus | string;
  note?: string;
}

export interface AppointmentListParams extends PageQuery {
  branchId?: ID;
  date?: string;
  status?: string;
  doctorId?: ID;
  patientId?: ID;
}

/* ------------------------------------------------------------------ */
/* Doctors                                                             */
/* ------------------------------------------------------------------ */

/** Mirrors `DoctorDtos.DoctorResponse`. */
export interface DoctorDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  departmentId: ID;
  departmentName?: string | null;
  userId?: ID | null;
  fullName: string;
  specialization?: string | null;
  qualification?: string | null;
  contactNumber?: string | null;
  email?: string | null;
  consultationFee: number;
  employmentStatus?: string | null;
  available: boolean;
}

/** Mirrors `DoctorDtos.DoctorSummaryDto` — the paged list projection. */
export interface DoctorSummaryDto {
  id: ID;
  branchId: ID;
  departmentId: ID;
  fullName: string;
  specialization?: string | null;
  contactNumber?: string | null;
  consultationFee: number;
  employmentStatus?: string | null;
  available: boolean;
}

/** Mirrors `DoctorDtos.DoctorRequest`. */
export interface DoctorRequest {
  branchId: ID;
  departmentId: ID;
  userId?: ID;
  fullName: string;
  specialization?: string;
  qualification?: string;
  contactNumber?: string;
  email?: string;
  consultationFee: number;
  employmentStatus?: string;
  available?: boolean;
}

/* ------------------------------------------------------------------ */
/* Consultations & prescriptions                                       */
/* ------------------------------------------------------------------ */

/**
 * NOT a backend shape — kept only because page code imports the name.
 * The backend has no vitals block on consultations; do not send it.
 */
export interface VitalsDto {
  heightCm?: number;
  weightKg?: number;
  temperatureC?: number;
  bloodPressure?: string;
  pulseBpm?: number;
  respiratoryRate?: number;
  oxygenSaturation?: number;
}

/** Mirrors `PrescriptionDtos.PrescriptionItemDto` / `PrescriptionItemInput`. */
export interface PrescriptionItemDto {
  id?: ID;
  medicineName: string;
  dosage?: string | null;
  frequency?: string | null;
  durationDays?: number | null;
  quantity?: number | null;
  instructions?: string | null;
}

/** Mirrors `ConsultationDtos.DiagnosisDto` / `DiagnosisInput`. */
export interface DiagnosisDto {
  id?: ID;
  code?: string | null;
  description: string;
  primary: boolean;
}

export type DiagnosisInput = DiagnosisDto;

/** Mirrors `ConsultationDtos.ConsultationDto`. */
export interface ConsultationDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  patientId: ID;
  doctorId?: ID | null;
  appointmentId?: ID | null;
  status: string;
  symptoms?: string | null;
  clinicalNotes?: string | null;
  diagnosisSummary?: string | null;
  followUpDate?: string | null;
  finalizedAt?: string | null;
  finalizedBy?: ID | null;
  amendmentReason?: string | null;
  amendedFromId?: ID | null;
  diagnoses: DiagnosisDto[];
}

/** Mirrors `ConsultationDtos.CreateConsultationRequest`. */
export interface ConsultationRequest {
  patientId: ID;
  branchId: ID;
  appointmentId?: ID;
  doctorId?: ID;
  symptoms?: string;
  clinicalNotes?: string;
  diagnosisSummary?: string;
  followUpDate?: string;
  diagnoses?: DiagnosisInput[];
}

/** Mirrors `ConsultationDtos.UpdateConsultationRequest`. */
export interface UpdateConsultationRequest {
  symptoms?: string;
  clinicalNotes?: string;
  diagnosisSummary?: string;
  followUpDate?: string;
  diagnoses?: DiagnosisInput[];
}

export interface ConsultationListParams extends PageQuery {
  branchId?: ID;
  patientId?: ID;
  doctorId?: ID;
  status?: string;
  from?: string;
  to?: string;
}

/* ------------------------------------------------------------------ */
/* Laboratory                                                          */
/* ------------------------------------------------------------------ */

/** Mirrors `LabDtos.LabTestDto`. */
export interface LabTestDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId?: ID | null;
  code: string;
  name: string;
  category?: string | null;
  unit?: string | null;
  referenceRange?: string | null;
  price: number;
  active: boolean;
}

/** Mirrors `LabDtos.LabRequestItemDto`. Lines are addressed by `id`, not `testId`. */
export interface LabRequestTestDto {
  id: ID;
  labTestId: ID;
  testCode: string;
  testName: string;
  status?: LabStatus | string;
  resultValue?: string | null;
  resultUnit?: string | null;
  referenceRange?: string | null;
  resultEnteredBy?: ID | null;
  resultEnteredAt?: string | null;
  flag?: string | null;
}

/** Mirrors `LabDtos.LabResultAttachmentDto`. */
export interface LabResultAttachmentDto {
  id: ID;
  labRequestId: ID;
  documentId: ID;
  fileName?: string | null;
  contentType?: string | null;
  storageKey?: string | null;
  uploadedBy?: ID | null;
  uploadedAt?: string | null;
}

/** Mirrors `LabDtos.LabRequestDto` — line items live under `items`. */
export interface LabRequestDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  patientId: ID;
  doctorId?: ID | null;
  consultationId?: ID | null;
  requestNumber: string;
  status: LabStatus | string;
  assignedTechnicianId?: ID | null;
  requestedAt: string;
  sampleCollectedAt?: string | null;
  completedAt?: string | null;
  verifiedAt?: string | null;
  verifiedBy?: ID | null;
  releasedAt?: string | null;
  releasedBy?: ID | null;
  notes?: string | null;
  items: LabRequestTestDto[];
  attachments: LabResultAttachmentDto[];
}

/** Mirrors `LabDtos.LabRequestSummaryDto` — list/history projection (no items). */
export interface LabRequestSummaryDto {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  patientId: ID;
  doctorId?: ID | null;
  consultationId?: ID | null;
  requestNumber: string;
  status: LabStatus | string;
  assignedTechnicianId?: ID | null;
  requestedAt: string;
  sampleCollectedAt?: string | null;
  completedAt?: string | null;
  verifiedAt?: string | null;
  releasedAt?: string | null;
  notes?: string | null;
}

/** Mirrors `LabDtos.LabRequestCreateRequest` — `branchId`/`doctorId` are required. */
export interface CreateLabRequest {
  branchId: ID;
  patientId: ID;
  doctorId: ID;
  consultationId?: ID;
  testIds: ID[];
  notes?: string;
}

/** Mirrors `LabDtos.LabResultLineRequest` — keyed by line-item `itemId`. */
export interface LabResultInput {
  itemId: ID;
  resultValue: string;
  resultUnit?: string;
  referenceRange?: string;
  flag?: string;
}

/** Mirrors `LabDtos.LabResultsRequest` — the array key is `items`. */
export interface LabResultUpdate {
  items: LabResultInput[];
}

export interface LabRequestListParams extends PageQuery {
  branchId?: ID;
  status?: string;
  patientId?: ID;
  doctorId?: ID;
  technicianId?: ID;
  from?: string;
  to?: string;
}

/* ------------------------------------------------------------------ */
/* Pharmacy                                                            */
/* ------------------------------------------------------------------ */

/** Mirrors `PharmacyDtos.MedicineDto` — pricing lives on batches, not the catalog row. */
export interface MedicineDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  name: string;
  genericName?: string | null;
  category?: string | null;
  manufacturer?: string | null;
  form?: string | null;
  strength?: string | null;
  reorderLevel: number;
  active: boolean;
}

/** Mirrors `PharmacyDtos.MedicineRequest`. */
export interface MedicineRequest {
  name: string;
  genericName?: string;
  category?: string;
  manufacturer?: string;
  form?: string;
  strength?: string;
  reorderLevel?: number;
  active?: boolean;
}

/** Mirrors `PharmacyDtos.DispenseItemRequest` — every line names its batch. */
export interface DispenseItemRequest {
  medicineId: ID;
  batchId: ID;
  quantity: number;
}

/** Mirrors `PharmacyDtos.DispenseRequest` — `branchId` + `prescriptionId` required. */
export interface DispenseRequest {
  branchId: ID;
  prescriptionId: ID;
  patientId: ID;
  items: DispenseItemRequest[];
  notes?: string;
}

/** Mirrors `PharmacyDtos.DispensingItemDto`. */
export interface DispenseItemDto {
  id: ID;
  medicineId: ID;
  medicineName: string;
  batchId: ID;
  batchNumber: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

/** Mirrors `PharmacyDtos.DispensingDto`. */
export interface DispenseRecordDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  prescriptionId: ID;
  patientId: ID;
  pharmacistId?: ID | null;
  dispensedAt?: string | null;
  totalAmount: number;
  notes?: string | null;
  items: DispenseItemDto[];
}

export interface MedicineListParams extends PageQuery {
  active?: boolean;
}

/* ------------------------------------------------------------------ */
/* Inventory, suppliers, purchases & transfers                         */
/* ------------------------------------------------------------------ */

/** Mirrors `InventoryDtos.SupplierDto`. */
export interface SupplierDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  name: string;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  active: boolean;
}

/** Mirrors `InventoryDtos.SupplierRequest`. */
export interface SupplierRequest {
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  active?: boolean;
}

/**
 * Mirrors `InventoryDtos.StockItemDto` — per-medicine branch aggregate.
 * (`InventoryItemDto` kept as an alias for page-level imports.)
 */
export interface StockItemDto {
  medicineId: ID;
  name: string;
  genericName?: string | null;
  category?: string | null;
  form?: string | null;
  strength?: string | null;
  reorderLevel: number;
  totalQuantity: number;
  batchCount: number;
  earliestExpiry?: string | null;
  lowStock: boolean;
}

export type InventoryItemDto = StockItemDto;

/** Legacy alias; the backend name is `StockItemDto`. */
export type StockRow = StockItemDto;

export interface InventoryListParams extends PageQuery {
  branchId?: ID;
}

export interface InventoryAdjustmentRequest {
  branchId: ID;
  medicineId: ID;
  batchId?: ID;
  quantityDelta: number;
  reason: string;
}

/** Mirrors `InventoryDtos.MovementDto`. Quantities are signed on the row. */
export interface StockMovementDto {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  medicineId?: ID | null;
  medicineName?: string | null;
  batchId?: ID | null;
  batchNumber?: string | null;
  movementType: string;
  quantity: number;
  referenceType?: string | null;
  referenceId?: ID | null;
  reason?: string | null;
  performedBy?: ID | null;
  occurredAt?: string | null;
}

export type InventoryTransactionDto = StockMovementDto;

/** Mirrors `InventoryDtos.PurchaseOrderItemDto`. */
export interface PurchaseOrderItemDto {
  id?: ID;
  medicineId: ID;
  medicineName?: string | null;
  quantityOrdered: number;
  quantityReceived: number;
  unitCost: number;
}

/** Mirrors `InventoryDtos.PurchaseOrderDto` — number is `poNumber`, total is `totalCost`. */
export interface PurchaseOrderDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  supplierId: ID;
  supplierName: string;
  poNumber: string;
  status: string;
  orderedAt: string;
  expectedAt?: string | null;
  receivedAt?: string | null;
  createdBy?: ID | null;
  notes?: string | null;
  totalCost: number;
  items: PurchaseOrderItemDto[];
}

/** Mirrors `InventoryDtos.PurchaseOrderRequest` — `branchId` is required. */
export interface PurchaseOrderRequest {
  branchId: ID;
  supplierId: ID;
  expectedAt?: string;
  notes?: string;
  items: Array<{
    medicineId: ID;
    quantityOrdered: number;
    unitCost: number;
  }>;
}

/** Mirrors `InventoryDtos.TransferItemDto`. */
export interface StockTransferItemDto {
  id?: ID;
  medicineId: ID;
  medicineName?: string | null;
  batchId?: ID | null;
  batchNumber?: string | null;
  quantity: number;
}

/** Mirrors `InventoryDtos.TransferDto`. */
export interface StockTransferDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  fromBranchId: ID;
  toBranchId: ID;
  transferNumber: string;
  status: string;
  requestedBy?: ID | null;
  approvedBy?: ID | null;
  dispatchedAt?: string | null;
  receivedAt?: string | null;
  notes?: string | null;
  items: StockTransferItemDto[];
}

/** Mirrors `InventoryDtos.TransferRequest`. */
export interface StockTransferRequest {
  fromBranchId: ID;
  toBranchId: ID;
  notes?: string;
  items: Array<{
    medicineId: ID;
    batchId?: ID;
    quantity: number;
  }>;
}

export interface SupplierListParams extends PageQuery {
  active?: boolean;
}

export interface PurchaseOrderListParams extends PageQuery {
  branchId?: ID;
  status?: string;
}

export interface StockTransferListParams extends PageQuery {
  branchId?: ID;
  status?: string;
}

/* ------------------------------------------------------------------ */
/* Billing & payments                                                  */
/* ------------------------------------------------------------------ */

/** Mirrors `BillingDtos.InvoiceItemResponse`. */
export interface InvoiceItemDto {
  id?: ID;
  itemType: string;
  description: string;
  referenceId?: ID | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

/** Mirrors `BillingDtos.InvoiceResponse` — paid/balance are `amountPaid`/`balanceDue`. */
export interface InvoiceDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  invoiceNumber: string;
  patientId: ID;
  status: InvoiceStatus | string;
  subtotal: number;
  discountAmount: number;
  taxRate?: number | null;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  notes?: string | null;
  issuedAt: string;
  dueAt?: string | null;
  createdBy?: ID | null;
  cancelledReason?: string | null;
  items: InvoiceItemDto[];
}

/** Mirrors `BillingDtos.InvoiceItemRequest` — `itemType` is required. */
export interface InvoiceItemRequest {
  itemType: string;
  description: string;
  referenceId?: ID;
  quantity: number;
  unitPrice: number;
}

/** Mirrors `BillingDtos.CreateInvoiceRequest` — `branchId` required, due date is `dueAt`. */
export interface InvoiceRequest {
  branchId: ID;
  patientId: ID;
  items: InvoiceItemRequest[];
  discountAmount?: number;
  taxRate?: number;
  notes?: string;
  dueAt?: string;
}

/** Mirrors `BillingDtos.PaymentResponse` — receiver is `receivedBy`/`receivedByName`. */
export interface PaymentDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId?: ID | null;
  invoiceId: ID;
  invoiceNumber?: string | null;
  receiptNumber?: string | null;
  amount: number;
  method: PaymentMethod | string;
  reference?: string | null;
  receivedBy?: ID | null;
  receivedByName?: string | null;
  receivedAt?: string | null;
  notes?: string | null;
}

/** Mirrors `BillingDtos.RecordPaymentRequest`. */
export interface PaymentRequest {
  invoiceId: ID;
  amount: number;
  method: PaymentMethod | string;
  reference?: string;
  notes?: string;
}

/** Mirrors `BillingDtos.CreateRefundRequest` — invoice is a body field, not a path segment. */
export interface RefundRequest {
  invoiceId: ID;
  paymentId?: ID;
  amount: number;
  reason: string;
}

export interface InvoiceListParams extends PageQuery {
  branchId?: ID;
  patientId?: ID;
  status?: string;
  from?: string;
  to?: string;
}

export interface PaymentListParams extends PageQuery {
  branchId?: ID;
  invoiceId?: ID;
  from?: string;
  to?: string;
}

/* ------------------------------------------------------------------ */
/* Human resources                                                     */
/* ------------------------------------------------------------------ */

/** Mirrors `HrDtos.EmployeeDto` (default shape — no salary). */
export interface EmployeeDto {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  branchCode?: string | null;
  branchName?: string | null;
  employeeNumber: string;
  userId?: ID | null;
  fullName: string;
  gender?: string | null;
  dateOfBirth?: string | null;
  phone?: string | null;
  email?: string | null;
  departmentId?: ID | null;
  departmentName?: string | null;
  designation?: string | null;
  employmentStatus?: string | null;
  joiningDate: string;
  active: boolean;
}

/**
 * Mirrors `HrDtos.EmployeeDetailDto` — the `EmployeeDto` shape plus `salary`,
 * returned only to callers holding `SALARY_READ`. HR reads return the sealed
 * `EmployeeView` union; `EmployeeDetailDto` is the elevated member.
 */
export interface EmployeeDetailDto extends EmployeeDto {
  salary?: number | null;
}

export type EmployeeView = EmployeeDto | EmployeeDetailDto;

/** Mirrors `HrDtos.CreateEmployeeRequest` / `UpdateEmployeeRequest`. */
export interface EmployeeRequest {
  branchId: ID;
  userId?: ID;
  fullName: string;
  gender?: string;
  dateOfBirth?: string;
  phone?: string;
  email?: string;
  departmentId?: ID;
  designation?: string;
  employmentStatus?: string;
  joiningDate: string;
  salary?: number;
  active?: boolean;
}

/** Mirrors `HrDtos.LeaveRequestDto`. */
export interface LeaveRequestDto {
  id: ID;
  organizationId?: ID | null;
  branchId?: ID | null;
  employeeId: ID;
  employeeNumber?: string | null;
  employeeName: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  days: number;
  reason?: string | null;
  status: LeaveStatus | string;
  decidedBy?: ID | null;
  decidedAt?: string | null;
  decisionNote?: string | null;
}

/** Mirrors `HrDtos.CreateLeaveRequest`. */
export interface LeaveRequestInput {
  employeeId: ID;
  leaveType: string;
  startDate: string;
  endDate: string;
  reason?: string;
}

/** Mirrors `HrDtos.LeaveDecisionRequest` — the field is `note`, singular, no status. */
export interface LeaveDecisionRequest {
  note?: string;
}

/** Mirrors `HrDtos.AttendanceDto` — the day field is `attendanceDate`. */
export interface AttendanceDto {
  id: ID;
  organizationId?: ID | null;
  branchId?: ID | null;
  employeeId: ID;
  employeeNumber?: string | null;
  employeeName?: string | null;
  attendanceDate: string;
  checkIn?: string | null;
  checkOut?: string | null;
  status: string;
  notes?: string | null;
}

/** Mirrors `HrDtos.AttendanceRecordRequest` — the request day field is `date`. */
export interface AttendanceRequest {
  employeeId: ID;
  date: string;
  checkIn?: string;
  checkOut?: string;
  status: string;
  notes?: string;
}

export interface EmployeeListParams extends PageQuery {
  branchId?: ID;
  departmentId?: ID;
  status?: string;
}

export interface LeaveListParams extends PageQuery {
  branchId?: ID;
  status?: string;
  employeeId?: ID;
}

export interface AttendanceListParams extends PageQuery {
  branchId?: ID;
  date?: string;
  employeeId?: ID;
}

/* ------------------------------------------------------------------ */
/* Reports & dashboards                                                */
/* ------------------------------------------------------------------ */

export interface TimeSeriesPoint {
  label: string;
  value: number;
  secondaryValue?: number;
}

export interface BranchDashboardSummary {
  branchId?: ID;
  branchName?: string;
  totalPatients?: number;
  newPatientsToday?: number;
  newPatientsMonth?: number;
  appointmentsToday?: number;
  completedAppointmentsToday?: number;
  pendingLabRequests?: number;
  pendingPrescriptions?: number;
  lowStockItems?: number;
  outOfStockItems?: number;
  revenueToday?: number;
  revenueMonth?: number;
  outstandingBalance?: number;
  activeStaff?: number;
  appointmentsByStatus?: Record<string, number>;
  revenueTrend?: TimeSeriesPoint[];
  patientTrend?: TimeSeriesPoint[];
  topDoctors?: Array<{ doctorId?: ID; doctorName: string; appointments: number }>;
}

export interface OrganizationDashboardSummary extends BranchDashboardSummary {
  organizationName?: string;
  totalOrganizations?: number;
  totalBranches?: number;
  activeBranches?: number;
  totalUsers?: number;
  totalEmployees?: number;
  revenueYear?: number;
  branchRevenues?: Array<{ branchId: ID; branchName: string; revenue: number }>;
}

export interface ReportColumn {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'currency' | 'date' | 'datetime';
}

export interface ReportRow {
  [key: string]: string | number | null;
}

export interface ReportResult {
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: Record<string, number>;
  generatedAt?: string;
}

export type ReportKind =
  | 'REVENUE'
  | 'APPOINTMENTS'
  | 'PATIENTS'
  | 'INVENTORY'
  | 'LABORATORY'
  | 'PHARMACY'
  | 'HR'
  | 'AUDIT';

export interface ReportQuery {
  type?: ReportKind | string;
  branchId?: ID;
  fromDate?: string;
  toDate?: string;
  groupBy?: string;
  format?: 'json' | 'csv' | 'pdf';
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

/** Mirrors `NotificationDtos.NotificationDto` — there is no `link` field. */
export interface NotificationDto {
  id: ID;
  type: NotificationType | string;
  title: string;
  message: string;
  entityType?: string | null;
  entityId?: ID | null;
  read: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface NotificationListParams extends PageQuery {
  unreadOnly?: boolean;
  type?: string;
}

/* ------------------------------------------------------------------ */
/* Documents                                                           */
/* ------------------------------------------------------------------ */

/** Mirrors `DocumentDtos.DocumentDto`. */
export interface DocumentDto {
  id: ID;
  organizationId?: ID | null;
  branchId?: ID | null;
  uploadedBy?: ID | null;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  sha256?: string | null;
  entityType: string;
  entityId?: ID | null;
  category: string;
  createdAt?: string;
}

export interface DocumentListParams extends PageQuery {
  entityType?: string;
  entityId?: ID;
  branchId?: ID;
}

/**
 * Multipart parts for `POST /documents`. `entityType` and `category` are
 * required parts; there is no `description` part.
 */
export interface DocumentUploadMeta {
  file: File;
  entityType: string;
  entityId?: ID;
  category: string;
  branchId?: ID;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

/** Mirrors `SettingDtos.SettingDto` — addressed by `key`, no numeric id. */
export interface SystemSettingDto {
  key: string;
  value: string;
  description?: string | null;
  organizationId?: ID | null;
  platformDefault: boolean;
}

/** Mirrors `SettingDtos.UpdateSettingRequest`. */
export interface SettingUpdateRequest {
  value?: string;
  description?: string;
  platformDefault?: boolean;
}

/* ------------------------------------------------------------------ */
/* Audit log                                                           */
/* ------------------------------------------------------------------ */

/** Mirrors `AuditLogDtos.AuditLogDto`. */
export interface AuditLogDto {
  id: ID;
  organizationId?: ID | null;
  branchId?: ID | null;
  userId?: ID | null;
  userEmail?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  details?: string | null;
  correlationId?: string | null;
  ipAddress?: string | null;
  createdAt?: string;
}

export interface AuditLogParams extends PageQuery {
  action?: string;
  branchId?: ID;
  from?: string;
  to?: string;
}

/* ------------------------------------------------------------------ */
/* Patient timeline & lookup                                           */
/* ------------------------------------------------------------------ */

export interface PatientLookupParams {
  /** Free-text match on name, patient number or phone. */
  query: string;
  limit?: number;
}

/** Compact row for the type-ahead patient picker. */
export interface PatientLookupDto {
  id: ID;
  patientNumber: string;
  fullName: string;
  phone?: string | null;
  dateOfBirth?: string | null;
  gender?: Gender | string | null;
  branchId?: ID | null;
}

/**
 * Mirrors `PatientDtos.PatientTimelineDto`. The endpoint takes no query
 * params — it returns the patient plus their full appointment history.
 * (`PatientTimelineEntryDto` kept as a deprecated alias shell; no backend
 * entry-list shape exists.)
 */
export interface PatientTimelineEntryDto {
  id: ID;
  type: string;
  occurredAt: string;
  title: string;
}

export interface PatientTimelineDto {
  patient: PatientDto;
  appointments: AppointmentDto[];
}

/* ------------------------------------------------------------------ */
/* Doctor availability                                                 */
/* ------------------------------------------------------------------ */

export interface DoctorListParams extends PageQuery {
  branchId?: ID;
  departmentId?: ID;
}

/** The availability endpoint accepts a single optional `date`. */
export interface DoctorAvailabilityParams {
  date?: string;
}

/** Mirrors `DoctorDtos.DoctorSlotDto`. */
export interface DoctorAvailabilitySlotDto {
  startTime: string;
  endTime: string;
  booked: boolean;
}

/** Mirrors `DoctorDtos.DoctorAvailabilityDto`. */
export interface DoctorAvailabilityDto {
  doctorId: ID;
  doctorName?: string | null;
  date?: string | null;
  available: boolean;
  employmentStatus?: string | null;
  slots: DoctorAvailabilitySlotDto[];
}

/* ------------------------------------------------------------------ */
/* Prescriptions & consultation lifecycle                              */
/* ------------------------------------------------------------------ */

/** Mirrors `ConsultationDtos.AmendConsultationRequest` — `POST /{id}/finalize` takes no body. */
export interface ConsultationAmendRequest {
  amendmentReason: string;
}

/** Mirrors `ConsultationDtos.AmendConsultationResponse`. */
export interface AmendConsultationResponse {
  originalId: ID;
  consultation: ConsultationDto;
}

/** Mirrors `PrescriptionDtos.PrescriptionDto`. */
export interface PrescriptionDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId?: ID | null;
  consultationId?: ID | null;
  patientId: ID;
  doctorId?: ID | null;
  status: string;
  issuedAt?: string | null;
  notes?: string | null;
  items: PrescriptionItemDto[];
}

/**
 * Mirrors `PrescriptionDtos.CreatePrescriptionRequest` / `UpdatePrescriptionRequest`.
 * Created under `POST /consultations/{consultationId}/prescriptions` — the
 * consultation id is the path segment, not a body field.
 */
export interface PrescriptionRequest {
  notes?: string;
  items: PrescriptionItemDto[];
}

/** Mirrors `PrescriptionDtos.CancelPrescriptionRequest`. */
export interface CancelPrescriptionRequest {
  reason: string;
}

export interface PrescriptionListParams extends PageQuery {
  branchId?: ID;
  patientId?: ID;
  status?: string;
}

/** `branchId` is a required query param on `GET /prescriptions/pending-dispense`. */
export interface PendingDispenseParams {
  branchId: ID;
}

/* ------------------------------------------------------------------ */
/* Laboratory catalog & workflow requests                              */
/* ------------------------------------------------------------------ */

/** Mirrors `LabDtos.LabTestRequest`. */
export interface LabTestRequest {
  code: string;
  name: string;
  category: string;
  unit?: string;
  referenceRange?: string;
  price: number;
  branchId?: ID;
  active?: boolean;
}

export interface LabTestListParams extends PageQuery {
  branchId?: ID;
  category?: string;
  active?: boolean;
}

export interface LabTestStatusRequest {
  active: boolean;
}

/** Mirrors `LabDtos.AssignTechnicianRequest` — field is `technicianId`. */
export interface LabAssignTechnicianRequest {
  technicianId: ID;
}

export interface LabRequestCancelRequest {
  reason: string;
}

/* ------------------------------------------------------------------ */
/* Pharmacy batches & stock alerts                                     */
/* ------------------------------------------------------------------ */

/** Mirrors `PharmacyDtos.MedicineBatchDto` — stock on hand is `quantityOnHand`. */
export interface MedicineBatchDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId: ID;
  medicineId: ID;
  medicineName?: string | null;
  batchNumber: string;
  expiryDate: string;
  purchasePrice: number;
  sellingPrice: number;
  quantityOnHand: number;
}

/**
 * Mirrors `PharmacyDtos.MedicineBatchRequest`. The medicine id is the path
 * segment (`/pharmacy/medicines/{medicineId}/batches`), not a body field.
 */
export interface MedicineBatchRequest {
  branchId: ID;
  batchNumber: string;
  expiryDate: string;
  purchasePrice: number;
  sellingPrice: number;
  quantityOnHand: number;
}

export interface MedicineBatchListParams {
  branchId?: ID;
}

/** Backend name for `DispenseRecordDto` (`PharmacyDtos.DispensingDto`). */
export type DispensingDto = DispenseRecordDto;
export type DispenseItemInput = DispenseItemRequest;

export interface DispenseListParams extends PageQuery {
  branchId: ID;
  patientId?: ID;
  from?: string;
  to?: string;
}

export interface StockAlertParams {
  branchId?: ID;
}

/** Mirrors `PharmacyDtos.LowStockDto`. */
export interface LowStockDto {
  medicineId: ID;
  medicineName: string;
  genericName?: string | null;
  reorderLevel: number;
  totalQuantity: number;
}

/** Mirrors `PharmacyDtos.ExpiringBatchDto`. */
export interface ExpiringBatchDto {
  batchId: ID;
  medicineId: ID;
  medicineName: string;
  batchNumber: string;
  expiryDate: string;
  daysToExpiry: number;
  quantityOnHand: number;
}

/** Mirrors `PharmacyDtos.StockAlertsDto` — one object, two lists. */
export interface StockAlertsDto {
  lowStock: LowStockDto[];
  expiringBatches: ExpiringBatchDto[];
}

/** @deprecated Backend shape is `LowStockDto` inside `StockAlertsDto`. */
export type StockAlert = LowStockDto;

/* ------------------------------------------------------------------ */
/* Inventory stock, movements & procurement actions                    */
/* ------------------------------------------------------------------ */

/** Legacy alias — see `StockItemDto` above (`InventoryDtos.StockItemDto`). */
export type StockListParams = InventoryListParams;

export interface StockMovementListParams extends PageQuery {
  branchId?: ID;
  medicineId?: ID;
  /** Query key is `type` (the `MovementType` enum), not `movementType`. */
  type?: string;
  from?: string;
  to?: string;
}

/** Mirrors `InventoryDtos.AdjustmentRequest`. Adjustment returns a `MovementDto`. */
export interface StockAdjustmentRequest {
  branchId: ID;
  medicineId: ID;
  batchId?: ID;
  quantityDelta: number;
  reason: string;
}

/** Mirrors `InventoryDtos.ReceiveRequest` — approve takes no body at all. */
export interface PurchaseOrderReceiveRequest {
  items: Array<{
    itemId: ID;
    quantityReceived: number;
    batchNumber?: string;
    expiryDate?: string;
  }>;
}

/** Mirrors `InventoryDtos.TransferRejectRequest` — the only transfer body that exists. */
export interface StockTransferRejectRequest {
  reason?: string;
}

/* ------------------------------------------------------------------ */
/* Billing receipts, refunds, collections & summaries                  */
/* ------------------------------------------------------------------ */

/** Mirrors `BillingDtos.ReceiptLine`. */
export interface ReceiptLineDto {
  itemType: string;
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

/** Mirrors `BillingDtos.ReceiptResponse` — keyed off the payment, priced off the invoice. */
export interface ReceiptDto {
  organizationName?: string | null;
  organizationLegalName?: string | null;
  organizationAddress?: string | null;
  branchName?: string | null;
  branchCode?: string | null;
  branchAddress?: string | null;
  branchCity?: string | null;
  branchContactNumber?: string | null;
  branchEmail?: string | null;
  invoiceNumber: string;
  patientId: ID;
  invoiceStatus: string;
  issuedAt?: string | null;
  dueAt?: string | null;
  items: ReceiptLineDto[];
  subtotal: number;
  discountAmount: number;
  taxRate?: number | null;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  refundedAmount: number;
  receiptNumber?: string | null;
  paymentAmount: number;
  paymentMethod: PaymentMethod | string;
  paymentReference?: string | null;
  receivedAt?: string | null;
  receivedByName?: string | null;
  notes?: string | null;
}

export type ReceiptResponse = ReceiptDto;

/** Mirrors `BillingDtos.CancelInvoiceRequest`. */
export interface InvoiceCancelRequest {
  reason: string;
}

/** Mirrors `BillingDtos.InvoiceDiscountRequest` — the amount field is `amount`. */
export interface InvoiceDiscountRequest {
  amount: number;
  reason: string;
}

/** Mirrors `BillingDtos.RefundResponse`. */
export interface RefundDto extends AuditTrail {
  id: ID;
  organizationId?: ID | null;
  branchId?: ID | null;
  invoiceId: ID;
  invoiceNumber?: string | null;
  paymentId?: ID | null;
  amount: number;
  reason?: string | null;
  approvedBy?: ID | null;
  refundedAt?: string | null;
}

/** Mirrors `FinanceReportService.dailyCollection(branchId, date)` — one day, not a range. */
export interface DailyCollectionParams {
  branchId: ID;
  date?: string;
}

/** Mirrors `BillingDtos.MethodTotal`. */
export interface MethodTotalDto {
  method: PaymentMethod | string;
  count: number;
  amount: number;
}

/** Mirrors `BillingDtos.DailyCollectionResponse`. */
export interface DailyCollectionDto {
  branchId: ID;
  date: string;
  paymentCount: number;
  grossAmount: number;
  refundAmount: number;
  netAmount: number;
  byMethod: MethodTotalDto[];
}

export interface OutstandingParams {
  branchId: ID;
}

/** Mirrors `BillingDtos.OutstandingResponse` — totals only, no per-invoice rows. */
export interface OutstandingSummaryDto {
  branchId: ID;
  asOf: string;
  invoiceCount: number;
  totalOutstanding: number;
  currency?: string | null;
}

export interface FinancialSummaryParams {
  branchId?: ID;
  from?: string;
  to?: string;
}

/** Mirrors `BillingDtos.BranchSummaryResponse`. */
export interface BranchFinancialSummaryDto {
  branchId: ID;
  branchCode?: string | null;
  branchName: string;
  from?: string | null;
  to?: string | null;
  invoiceCount: number;
  paymentCount: number;
  invoicedTotal: number;
  discountTotal: number;
  taxTotal: number;
  collectedTotal: number;
  refundedTotal: number;
  netCollected: number;
  outstandingBalance: number;
}

/** Mirrors `BillingDtos.OrganizationSummaryResponse`. */
export interface OrganizationFinancialSummaryDto {
  organizationId?: ID | null;
  organizationName?: string | null;
  from?: string | null;
  to?: string | null;
  invoiceCount: number;
  paymentCount: number;
  invoicedTotal: number;
  discountTotal: number;
  taxTotal: number;
  collectedTotal: number;
  refundedTotal: number;
  netCollected: number;
  outstandingBalance: number;
  branches: BranchFinancialSummaryDto[];
}

/* ------------------------------------------------------------------ */
/* HR detail, status, bulk attendance & summary                        */
/* ------------------------------------------------------------------ */

export interface EmployeeStatusRequest {
  status: string;
}

export interface BulkAttendanceRecord {
  employeeId: ID;
  date: string;
  status: string;
  checkIn?: string;
  checkOut?: string;
  notes?: string;
}

/** Mirrors `HrDtos.AttendanceBulkRequest` — each record carries its own `date`. */
export interface BulkAttendanceRequest {
  records: BulkAttendanceRecord[];
}

/** Mirrors `HrDtos.AttendanceBulkResult`. */
export interface AttendanceBulkResult {
  created: number;
  skipped: number;
  records: AttendanceDto[];
}

export interface DepartmentCountDto {
  departmentId?: ID | null;
  departmentName: string;
  count: number;
}

/** Mirrors `HrDtos.HrSummaryDto` (`GET /hr/summary?branchId=`). */
export interface HrSummary {
  branchId?: ID | null;
  date: string;
  headcount: number;
  headcountByStatus: Record<string, number>;
  presentToday: number;
  pendingLeaves: number;
}

export interface HrSummaryParams {
  branchId?: ID;
}

/* ------------------------------------------------------------------ */
/* Report aggregates & dashboards                                      */
/* ------------------------------------------------------------------ */

/** Query keys are `from`/`to` — the backend binds those names, not `fromDate`/`toDate`. */
export interface ReportDateRangeParams {
  branchId?: ID;
  from?: string;
  to?: string;
}

/** Mirrors `ReportDtos.MonthlySeriesPoint`. */
export interface MonthlyPoint {
  /** `YYYY-MM`. */
  month: string;
  value: number;
}

/** patients-/revenue-monthly take `branchId` + `months`, not a date range. */
export interface MonthlyReportParams {
  branchId?: ID;
  months?: number;
}

export interface BranchComparisonParams {
  from?: string;
  to?: string;
}

/** Mirrors `ReportDtos.BranchComparisonRow`. */
export interface BranchComparisonRow {
  branchId: ID;
  branchName: string;
  patients: number;
  appointments: number;
  revenue: number;
  outstanding: number;
}

export interface AppointmentStatusCount {
  status: string;
  count: number;
}

/** Mirrors `ReportDtos.DepartmentActivityRow`. */
export interface DepartmentActivityRow {
  departmentId?: ID | null;
  departmentName: string;
  appointments: number;
  completedAppointments: number;
}

/** Mirrors `ReportDtos.FinancialSummaryDto` (`GET /reports/financial`). */
export interface FinancialSummary {
  invoiced: number;
  collected: number;
  outstanding: number;
  refunded: number;
}

/** Mirrors `ReportDtos.SuperAdminDashboardDto` (`GET /reports/organization`). */
export interface SuperAdminDashboard {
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

/** Mirrors `ReportDtos.BranchDashboardDto` (`GET /reports/branch`). */
export interface BranchDashboard {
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

/** Mirrors `ReportDtos.AuditActionCount` — audit-summary returns a list of these rows. */
export interface AuditSummary {
  action: string;
  count: number;
}

/* ------------------------------------------------------------------ */
/* Notification counter & settings aliases                             */
/* ------------------------------------------------------------------ */

export interface UnreadCountDto {
  count: number;
}

/** Mirrors `NotificationDtos.ReadAllResult` (`POST /notifications/read-all`). */
export interface ReadAllResultDto {
  markedRead: number;
}

export type SettingDto = SystemSettingDto;

/** `GET /settings` takes no params and returns a bare list. */
export interface SettingListParams {
  category?: string;
  search?: string;
}

/* Re-exported so services can keep a single type-import source. */
export type { PageResponse } from './api';
