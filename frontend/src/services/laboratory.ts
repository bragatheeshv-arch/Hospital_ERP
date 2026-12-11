import { API_V1, get, patch, post, put } from '@/api/client';
import type {
  CreateLabRequest,
  LabAssignTechnicianRequest,
  LabRequestCancelRequest,
  LabRequestDto,
  LabRequestListParams,
  LabRequestSummaryDto,
  LabResultUpdate,
  LabTestDto,
  LabTestListParams,
  LabTestRequest,
  LabTestStatusRequest,
  PageResponse,
} from '@/types/domain';

const LAB = `${API_V1}/lab`;
const TESTS = `${LAB}/tests`;
const REQUESTS = `${LAB}/requests`;

/** `/api/v1/lab/tests` — catalog. */
export function listLabTests(params: LabTestListParams = {}): Promise<PageResponse<LabTestDto>> {
  return get<PageResponse<LabTestDto>>(TESTS, { params });
}

export function createLabTest(body: LabTestRequest): Promise<LabTestDto> {
  return post<LabTestDto>(TESTS, body);
}

export function updateLabTest(id: number, body: LabTestRequest): Promise<LabTestDto> {
  return put<LabTestDto>(`${TESTS}/${id}`, body);
}

export function setLabTestStatus(id: number, body: LabTestStatusRequest): Promise<LabTestDto> {
  return patch<LabTestDto>(`${TESTS}/${id}/status`, body);
}

/** `/api/v1/lab/requests` — list returns summary rows (no line items). */
export function listLabRequests(
  params: LabRequestListParams = {},
): Promise<PageResponse<LabRequestSummaryDto>> {
  return get<PageResponse<LabRequestSummaryDto>>(REQUESTS, { params });
}

export function getLabRequest(id: number): Promise<LabRequestDto> {
  return get<LabRequestDto>(`${REQUESTS}/${id}`);
}

export function createLabRequest(body: CreateLabRequest): Promise<LabRequestDto> {
  return post<LabRequestDto>(REQUESTS, body);
}

export function collectSample(id: number): Promise<LabRequestDto> {
  return post<LabRequestDto>(`${REQUESTS}/${id}/collect-sample`);
}

/** Backend subpath is `/assign` with body `{ technicianId }`. */
export function assignTechnician(
  id: number,
  body: LabAssignTechnicianRequest,
): Promise<LabRequestDto> {
  return post<LabRequestDto>(`${REQUESTS}/${id}/assign`, body);
}

export function enterResults(id: number, body: LabResultUpdate): Promise<LabRequestDto> {
  return put<LabRequestDto>(`${REQUESTS}/${id}/results`, body);
}

export function completeLabRequest(id: number): Promise<LabRequestDto> {
  return post<LabRequestDto>(`${REQUESTS}/${id}/complete`);
}

export function verifyLabRequest(id: number): Promise<LabRequestDto> {
  return post<LabRequestDto>(`${REQUESTS}/${id}/verify`);
}

export function releaseLabRequest(id: number): Promise<LabRequestDto> {
  return post<LabRequestDto>(`${REQUESTS}/${id}/release`);
}

export function cancelLabRequest(id: number, body: LabRequestCancelRequest): Promise<LabRequestDto> {
  return post<LabRequestDto>(`${REQUESTS}/${id}/cancel`, body);
}

/** `/api/v1/lab/patients/{patientId}/history` — bare list of summaries, not paged. */
export function patientLabHistory(patientId: number): Promise<LabRequestSummaryDto[]> {
  return get<LabRequestSummaryDto[]>(`${LAB}/patients/${patientId}/history`);
}

export const laboratoryApi = {
  listLabTests,
  createLabTest,
  updateLabTest,
  setLabTestStatus,
  listLabRequests,
  getLabRequest,
  createLabRequest,
  collectSample,
  assignTechnician,
  enterResults,
  completeLabRequest,
  verifyLabRequest,
  releaseLabRequest,
  cancelLabRequest,
  patientLabHistory,
};
