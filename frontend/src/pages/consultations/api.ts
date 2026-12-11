/**
 * Consultation workspace data layer.
 *
 * Every call delegates to the documented `src/services/*` functions by name;
 * this module only adapts payloads/results between the service/domain shapes
 * and the page contracts in `./types` (which mirror the backend records in
 * `ConsultationDtos` / `PrescriptionDtos`). No raw URLs live here.
 */
import {
  amendConsultation as svcAmendConsultation,
  createConsultation as svcCreateConsultation,
  createPrescription as svcCreatePrescription,
  finalizeConsultation as svcFinalizeConsultation,
  getConsultation as svcGetConsultation,
  issuePrescription as svcIssuePrescription,
  listConsultations as svcListConsultations,
  listPrescriptions as svcListPrescriptions,
  updateConsultation as svcUpdateConsultation,
} from '@/services/consultations';
import { getDoctor as svcGetDoctor, listDoctors as svcListDoctors } from '@/services/doctors';
import { getPatient as svcGetPatient, listPatients as svcListPatients } from '@/services/patients';
import { usersApi } from '@/services/users';
import type { PageResponse } from '../../types/api';
import type {
  ConsultationAmendResponse,
  ConsultationCreateRequest,
  ConsultationDto,
  ConsultationListParams,
  ConsultationUpdateRequest,
  DoctorSummary,
  PatientDetail,
  PatientSummary,
  PrescriptionCreateRequest,
  PrescriptionDto,
  UserSummary,
} from './types';

/* eslint-disable @typescript-eslint/no-explicit-any -- boundary mapping to service shapes. */

function asPage<T>(raw: unknown, map: (row: any) => T): PageResponse<T> {
  if (Array.isArray(raw)) {
    return {
      content: raw.map(map),
      page: 0,
      size: raw.length,
      totalElements: raw.length,
      totalPages: raw.length > 0 ? 1 : 0,
      first: true,
      last: true,
    };
  }
  const page = (raw ?? {}) as any;
  const content = Array.isArray(page.content) ? page.content : [];
  return {
    content: content.map(map),
    page: page.page ?? 0,
    size: page.size ?? content.length,
    totalElements: page.totalElements ?? content.length,
    totalPages: page.totalPages ?? 1,
    first: page.first ?? true,
    last: page.last ?? true,
  };
}

function patientSummary(row: any): PatientSummary {
  const fullName =
    row.fullName ??
    [row.firstName, row.middleName, row.lastName].filter(Boolean).join(' ').trim();
  return {
    ...row,
    id: row.id,
    branchId: row.branchId,
    patientNumber: row.patientNumber ?? '',
    fullName: fullName || `Patient #${row.id}`,
    dateOfBirth: row.dateOfBirth ?? null,
    gender: row.gender ?? null,
    phone: row.phone ?? null,
    active: row.active ?? true,
  };
}

function doctorSummary(row: any): DoctorSummary {
  return {
    ...row,
    id: row.id,
    branchId: row.branchId,
    departmentId: row.departmentId ?? null,
    fullName: row.fullName ?? `Doctor #${row.id}`,
    specialization: row.specialization ?? row.specialty ?? null,
    contactNumber: row.contactNumber ?? row.phone ?? null,
    consultationFee: row.consultationFee,
    employmentStatus: row.employmentStatus ?? null,
    available: row.available,
  };
}

export function listConsultations(
  params: ConsultationListParams,
): Promise<PageResponse<ConsultationDto>> {
  return svcListConsultations(
    {
      branchId: params.branchId,
      patientId: params.patientId,
      doctorId: params.doctorId,
      status: params.status,
      from: params.from,
      to: params.to,
      fromDate: params.from,
      toDate: params.to,
      page: params.page,
      size: params.size,
    } as any,
  ).then((raw) => asPage<ConsultationDto>(raw, (row) => row as ConsultationDto));
}

export function getConsultation(id: number): Promise<ConsultationDto> {
  return svcGetConsultation(id).then((row) => row as unknown as ConsultationDto);
}

export function createConsultation(
  body: ConsultationCreateRequest,
): Promise<ConsultationDto> {
  // Backend `CreateConsultationRequest` fields are exactly the local body;
  // the service domain type names them differently, so pass the body through.
  return svcCreateConsultation(body as any).then((row) => row as unknown as ConsultationDto);
}

export function updateConsultation(
  id: number,
  body: ConsultationUpdateRequest,
): Promise<ConsultationDto> {
  return svcUpdateConsultation(id, body as any).then(
    (row) => row as unknown as ConsultationDto,
  );
}

export function finalizeConsultation(id: number): Promise<ConsultationDto> {
  return svcFinalizeConsultation(id).then((row) => row as unknown as ConsultationDto);
}

export function amendConsultation(
  id: number,
  amendmentReason: string,
): Promise<ConsultationAmendResponse> {
  // Backend `AmendConsultationRequest` binds `amendmentReason`; the service
  // domain type calls the same field `reason`. Send both keys.
  return svcAmendConsultation(id, { reason: amendmentReason, amendmentReason } as any).then(
    (raw) => {
      const result = raw as any;
      const consultation = (result?.consultation ?? result) as ConsultationDto;
      return {
        originalId: result?.originalId ?? id,
        consultation,
      };
    },
  );
}

/* ------------------------------------------------------------------ */
/* Prescriptions                                                       */
/* ------------------------------------------------------------------ */

export function listPatientPrescriptions(
  patientId: number,
): Promise<PageResponse<PrescriptionDto>> {
  return svcListPrescriptions({ patientId, page: 0, size: 200 }).then((raw) =>
    asPage<PrescriptionDto>(raw, (row) => row as PrescriptionDto),
  );
}

export function createPrescription(
  consultationId: number,
  body: PrescriptionCreateRequest,
): Promise<PrescriptionDto> {
  // Backend route is `POST /consultations/{id}/prescriptions`.
  return svcCreatePrescription(consultationId, body as any).then(
    (row) => row as unknown as PrescriptionDto,
  );
}

export function issuePrescription(id: number): Promise<PrescriptionDto> {
  return svcIssuePrescription(id).then((row) => row as unknown as PrescriptionDto);
}

/* ------------------------------------------------------------------ */
/* Lookups                                                             */
/* ------------------------------------------------------------------ */

export function searchPatients(
  search: string,
  branchId: number | null,
  size = 8,
): Promise<PageResponse<PatientSummary>> {
  return svcListPatients({
    search: search.trim() || undefined,
    branchId: branchId ?? undefined,
    active: true,
    page: 0,
    size,
  } as any).then((raw) => asPage<PatientSummary>(raw, patientSummary));
}

export function getPatient(id: number): Promise<PatientDetail> {
  return svcGetPatient(id).then((row) => {
    const summary = patientSummary(row);
    return { ...summary, ...(row as any) } as PatientDetail;
  });
}

export function listDoctors(branchId: number | null): Promise<PageResponse<DoctorSummary>> {
  return svcListDoctors({ branchId: branchId ?? undefined, page: 0, size: 200 } as any).then(
    (raw) => asPage<DoctorSummary>(raw, doctorSummary),
  );
}

export function getDoctor(id: number): Promise<DoctorSummary> {
  return svcGetDoctor(id).then((row) => doctorSummary(row));
}

export function getUser(id: number): Promise<UserSummary> {
  return usersApi.get(id).then((row) => row as unknown as UserSummary);
}

export function listDoctorUsers(
  branchId: number | null,
): Promise<PageResponse<UserSummary>> {
  return usersApi
    .list({ role: 'DOCTOR', branchId: branchId ?? undefined, page: 0, size: 200 })
    .then((raw) => asPage<UserSummary>(raw, (row) => row as UserSummary));
}
