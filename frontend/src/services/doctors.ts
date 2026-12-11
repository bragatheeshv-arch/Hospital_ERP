import { API_V1, get, post, put } from '@/api/client';
import type {
  DoctorAvailabilityDto,
  DoctorAvailabilityParams,
  DoctorDto,
  DoctorListParams,
  DoctorRequest,
  DoctorSummaryDto,
  PageResponse,
} from '@/types/domain';

const DOCTORS = `${API_V1}/doctors`;

/** `/api/v1/doctors` — doctor directory and slot templates. List rows are summaries. */
export function listDoctors(
  params: DoctorListParams = {},
): Promise<PageResponse<DoctorSummaryDto>> {
  return get<PageResponse<DoctorSummaryDto>>(DOCTORS, { params });
}

export function getDoctor(id: number): Promise<DoctorDto> {
  return get<DoctorDto>(`${DOCTORS}/${id}`);
}

export function createDoctor(body: DoctorRequest): Promise<DoctorDto> {
  return post<DoctorDto>(DOCTORS, body);
}

export function updateDoctor(id: number, body: DoctorRequest): Promise<DoctorDto> {
  return put<DoctorDto>(`${DOCTORS}/${id}`, body);
}

/** Slot template for one date (`?date=`), not a range or weekly template. */
export function doctorAvailability(
  id: number,
  params: DoctorAvailabilityParams = {},
): Promise<DoctorAvailabilityDto> {
  return get<DoctorAvailabilityDto>(`${DOCTORS}/${id}/availability`, { params });
}

export const doctorsApi = {
  listDoctors,
  getDoctor,
  createDoctor,
  updateDoctor,
  doctorAvailability,
};
