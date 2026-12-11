import { API_V1, get, patch, post, put } from '@/api/client';
import type {
  AppointmentDto,
  AppointmentListParams,
  AppointmentRequest,
  AppointmentStatusRequest,
  AppointmentUpdateRequest,
  PageResponse,
} from '@/types/domain';

const APPOINTMENTS = `${API_V1}/appointments`;

/** `/api/v1/appointments` — booking, check-in and status transitions. */
export function listAppointments(
  params: AppointmentListParams = {},
): Promise<PageResponse<AppointmentDto>> {
  return get<PageResponse<AppointmentDto>>(APPOINTMENTS, { params });
}

export function getAppointment(id: number): Promise<AppointmentDto> {
  return get<AppointmentDto>(`${APPOINTMENTS}/${id}`);
}

export function createAppointment(body: AppointmentRequest): Promise<AppointmentDto> {
  return post<AppointmentDto>(APPOINTMENTS, body);
}

export function updateAppointment(
  id: number,
  body: AppointmentUpdateRequest,
): Promise<AppointmentDto> {
  return put<AppointmentDto>(`${APPOINTMENTS}/${id}`, body);
}

export function updateAppointmentStatus(
  id: number,
  body: AppointmentStatusRequest,
): Promise<AppointmentDto> {
  return patch<AppointmentDto>(`${APPOINTMENTS}/${id}/status`, body);
}

/** Today's queue for the active branch — bare list, `?branchId=` only. */
export function todayAppointments(branchId?: number): Promise<AppointmentDto[]> {
  return get<AppointmentDto[]>(`${APPOINTMENTS}/today`, {
    params: branchId !== undefined ? { branchId } : undefined,
  });
}

export const appointmentsApi = {
  listAppointments,
  getAppointment,
  createAppointment,
  updateAppointment,
  updateAppointmentStatus,
  todayAppointments,
};
