import { API_V1, get, patch, post, put } from '@/api/client';
import type {
  DepartmentDto,
  DepartmentRequest,
  DepartmentStatusRequest,
} from '@/types/domain';

/**
 * Departments nest under their branch for reads/creates and stand alone for
 * update/status (`DepartmentController`):
 * - `GET|POST /branches/{branchId}/departments`
 * - `PUT /departments/{id}`, `PATCH /departments/{id}/status`
 * There is no flat `GET /departments`, `GET /departments/{id}`, or DELETE.
 */
export const departmentsApi = {
  list: (branchId: number): Promise<DepartmentDto[]> =>
    get<DepartmentDto[]>(`${API_V1}/branches/${branchId}/departments`),

  create: (branchId: number, body: DepartmentRequest): Promise<DepartmentDto> =>
    post<DepartmentDto>(`${API_V1}/branches/${branchId}/departments`, body),

  update: (id: number, body: DepartmentRequest): Promise<DepartmentDto> =>
    put<DepartmentDto>(`${API_V1}/departments/${id}`, body),

  setStatus: (id: number, body: DepartmentStatusRequest): Promise<DepartmentDto> =>
    patch<DepartmentDto>(`${API_V1}/departments/${id}/status`, body),
};
