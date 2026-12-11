/**
 * Wire contracts for the consultation workspace.
 *
 * These mirror `com.medicalerp.consultation.dto.ConsultationDtos` and
 * `PrescriptionDtos` exactly. The shared `types/domain.ts` still carries the
 * previous field names, so this module keeps the pages honest against the
 * records the backend actually serialises.
 */

export type ConsultationStatus = 'DRAFT' | 'FINALIZED' | 'AMENDED';

export type PrescriptionStatus =
  | 'DRAFT'
  | 'ISSUED'
  | 'DISPENSED'
  | 'PARTIALLY_DISPENSED'
  | 'CANCELLED';

export interface DiagnosisDto {
  id: number;
  code?: string | null;
  description: string;
  primary: boolean;
}

export interface ConsultationDto {
  id: number;
  organizationId: number;
  branchId: number;
  patientId: number;
  doctorId: number;
  appointmentId?: number | null;
  status: ConsultationStatus | string;
  symptoms?: string | null;
  clinicalNotes?: string | null;
  diagnosisSummary?: string | null;
  followUpDate?: string | null;
  finalizedAt?: string | null;
  finalizedBy?: number | null;
  amendmentReason?: string | null;
  amendedFromId?: number | null;
  diagnoses: DiagnosisDto[];
  createdAt: string;
  updatedAt: string;
}

export interface DiagnosisInput {
  code?: string;
  description: string;
  primary: boolean;
}

export interface ConsultationCreateRequest {
  patientId: number;
  branchId: number;
  appointmentId?: number;
  doctorId?: number;
  symptoms?: string;
  clinicalNotes?: string;
  diagnosisSummary?: string;
  followUpDate?: string;
  diagnoses?: DiagnosisInput[];
}

export interface ConsultationUpdateRequest {
  symptoms?: string;
  clinicalNotes?: string;
  diagnosisSummary?: string;
  followUpDate?: string;
  diagnoses?: DiagnosisInput[];
}

export interface ConsultationAmendResponse {
  originalId: number;
  consultation: ConsultationDto;
}

export interface ConsultationListParams {
  branchId?: number;
  patientId?: number;
  doctorId?: number;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  size?: number;
}

/* ------------------------------------------------------------------ */
/* Prescriptions                                                       */
/* ------------------------------------------------------------------ */

export interface PrescriptionItemDto {
  id: number;
  medicineName: string;
  dosage?: string | null;
  frequency?: string | null;
  durationDays?: number | null;
  quantity?: number | null;
  instructions?: string | null;
}

export interface PrescriptionDto {
  id: number;
  organizationId: number;
  branchId: number;
  consultationId: number;
  patientId: number;
  doctorId: number;
  status: PrescriptionStatus | string;
  issuedAt?: string | null;
  notes?: string | null;
  items: PrescriptionItemDto[];
  createdAt: string;
  updatedAt: string;
}

export interface PrescriptionItemInput {
  medicineName: string;
  dosage?: string;
  frequency?: string;
  durationDays?: number;
  quantity?: number;
  instructions?: string;
}

export interface PrescriptionCreateRequest {
  notes?: string;
  items: PrescriptionItemInput[];
}

/* ------------------------------------------------------------------ */
/* Lookups                                                             */
/* ------------------------------------------------------------------ */

export interface PatientSummary {
  id: number;
  branchId: number;
  patientNumber: string;
  fullName: string;
  dateOfBirth?: string | null;
  gender?: string | null;
  phone?: string | null;
  active: boolean;
}

export interface PatientDetail extends PatientSummary {
  organizationId?: number | null;
  branchName?: string | null;
  email?: string | null;
  address?: string | null;
  bloodGroup?: string | null;
  allergies?: string | null;
}

export interface DoctorSummary {
  id: number;
  branchId: number;
  departmentId?: number | null;
  fullName: string;
  specialization?: string | null;
  contactNumber?: string | null;
  consultationFee?: number;
  employmentStatus?: string | null;
  available?: boolean;
}

export interface UserSummary {
  id: number;
  email: string;
  fullName: string;
  designation?: string | null;
  homeBranchId?: number | null;
  roles: string[];
  enabled: boolean;
}

/* ------------------------------------------------------------------ */
/* Form values                                                         */
/* ------------------------------------------------------------------ */

export interface DiagnosisRowValues {
  code: string;
  description: string;
}

export interface ConsultationFormValues {
  patientId: number;
  symptoms: string;
  clinicalNotes: string;
  followUpDate: string;
  diagnoses: DiagnosisRowValues[];
}

export interface ConsultationEditValues {
  symptoms: string;
  clinicalNotes: string;
  diagnosisSummary: string;
  followUpDate: string;
}

export interface PrescriptionFormValues {
  notes: string;
  items: Array<{
    medicineName: string;
    dosage: string;
    frequency: string;
    durationDays: string;
    quantity: string;
    instructions: string;
  }>;
}
