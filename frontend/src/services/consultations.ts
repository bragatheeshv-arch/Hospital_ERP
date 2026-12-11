import { API_V1, get, post, put } from '@/api/client';
import type {
  AmendConsultationResponse,
  CancelPrescriptionRequest,
  ConsultationAmendRequest,
  ConsultationDto,
  ConsultationListParams,
  ConsultationRequest,
  PageResponse,
  PendingDispenseParams,
  PrescriptionDto,
  PrescriptionListParams,
  PrescriptionRequest,
  UpdateConsultationRequest,
} from '@/types/domain';

const CONSULTATIONS = `${API_V1}/consultations`;
const PRESCRIPTIONS = `${API_V1}/prescriptions`;

/** `/api/v1/consultations` — encounters, finalize (no body) and amend. */
export function listConsultations(
  params: ConsultationListParams = {},
): Promise<PageResponse<ConsultationDto>> {
  return get<PageResponse<ConsultationDto>>(CONSULTATIONS, { params });
}

export function getConsultation(id: number): Promise<ConsultationDto> {
  return get<ConsultationDto>(`${CONSULTATIONS}/${id}`);
}

export function createConsultation(body: ConsultationRequest): Promise<ConsultationDto> {
  return post<ConsultationDto>(CONSULTATIONS, body);
}

export function updateConsultation(
  id: number,
  body: UpdateConsultationRequest,
): Promise<ConsultationDto> {
  return put<ConsultationDto>(`${CONSULTATIONS}/${id}`, body);
}

/** `POST /consultations/{id}/finalize` accepts no request body. */
export function finalizeConsultation(id: number): Promise<ConsultationDto> {
  return post<ConsultationDto>(`${CONSULTATIONS}/${id}/finalize`);
}

export function amendConsultation(
  id: number,
  body: ConsultationAmendRequest,
): Promise<AmendConsultationResponse> {
  return post<AmendConsultationResponse>(`${CONSULTATIONS}/${id}/amend`, body);
}

/**
 * Prescriptions are created under their consultation:
 * `POST /consultations/{consultationId}/prescriptions` with `{ notes?, items }`.
 */
export function createPrescription(
  consultationId: number,
  body: PrescriptionRequest,
): Promise<PrescriptionDto> {
  return post<PrescriptionDto>(`${CONSULTATIONS}/${consultationId}/prescriptions`, body);
}

/** `/api/v1/prescriptions` — prescription lifecycle. */
export function listPrescriptions(
  params: PrescriptionListParams = {},
): Promise<PageResponse<PrescriptionDto>> {
  return get<PageResponse<PrescriptionDto>>(PRESCRIPTIONS, { params });
}

export function getPrescription(id: number): Promise<PrescriptionDto> {
  return get<PrescriptionDto>(`${PRESCRIPTIONS}/${id}`);
}

export function updatePrescription(
  id: number,
  body: PrescriptionRequest,
): Promise<PrescriptionDto> {
  return put<PrescriptionDto>(`${PRESCRIPTIONS}/${id}`, body);
}

export function issuePrescription(id: number): Promise<PrescriptionDto> {
  return post<PrescriptionDto>(`${PRESCRIPTIONS}/${id}/issue`);
}

export function cancelPrescription(
  id: number,
  body: CancelPrescriptionRequest,
): Promise<PrescriptionDto> {
  return post<PrescriptionDto>(`${PRESCRIPTIONS}/${id}/cancel`, body);
}

/** Bare list (not paged); `branchId` is a required query param. */
export function pendingDispense(
  params: PendingDispenseParams,
): Promise<PrescriptionDto[]> {
  return get<PrescriptionDto[]>(`${PRESCRIPTIONS}/pending-dispense`, { params });
}

export const consultationsApi = {
  listConsultations,
  getConsultation,
  createConsultation,
  updateConsultation,
  finalizeConsultation,
  amendConsultation,
  createPrescription,
  listPrescriptions,
  getPrescription,
  updatePrescription,
  issuePrescription,
  cancelPrescription,
  pendingDispense,
};
