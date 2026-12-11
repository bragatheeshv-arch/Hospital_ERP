import { API_V1, get, post, put } from '@/api/client';
import type {
  PageResponse,
  PatientDto,
  PatientListParams,
  PatientLookupParams,
  PatientRequest,
  PatientSummaryDto,
  PatientTimelineDto,
  PatientUpdateRequest,
} from '@/types/domain';

const PATIENTS = `${API_V1}/patients`;

/** `/api/v1/patients` — registration, demographics and the clinical timeline. */
export function listPatients(
  params: PatientListParams = {},
): Promise<PageResponse<PatientSummaryDto>> {
  return get<PageResponse<PatientSummaryDto>>(PATIENTS, { params });
}

export function getPatient(id: number): Promise<PatientDto> {
  return get<PatientDto>(`${PATIENTS}/${id}`);
}

export function createPatient(body: PatientRequest): Promise<PatientDto> {
  return post<PatientDto>(PATIENTS, body);
}

export function updatePatient(id: number, body: PatientUpdateRequest): Promise<PatientDto> {
  return put<PatientDto>(`${PATIENTS}/${id}`, body);
}

/** No query params — returns `{ patient, appointments }`. */
export function getPatientTimeline(patientId: number): Promise<PatientTimelineDto> {
  return get<PatientTimelineDto>(`${PATIENTS}/${patientId}/timeline`);
}

/** Type-ahead lookup for the patient picker (`?query=&limit=`), summary rows. */
export function lookupPatients(params: PatientLookupParams): Promise<PatientSummaryDto[]> {
  return get<PatientSummaryDto[]>(`${PATIENTS}/lookup`, { params });
}

export const patientsApi = {
  listPatients,
  getPatient,
  createPatient,
  updatePatient,
  getPatientTimeline,
  lookupPatients,
};
