import { API_V1, get, put } from '@/api/client';
import type {
  PageQuery,
  PermissionDto,
  RoleDto,
  RoleRequest,
} from '@/types/domain';

export interface RoleListParams extends PageQuery {
  search?: string;
}

/**
 * `/api/v1/roles` + `/api/v1/permissions` — RBAC administration.
 * The backend exposes reads plus permission reassignment only:
 * there is no role create/update/delete endpoint.
 */
export const rolesApi = {
  /** Bare list — `GET /roles` is not paged and takes no params. */
  list: (): Promise<RoleDto[]> => get<RoleDto[]>(`${API_V1}/roles`),

  get: (id: number): Promise<RoleDto> => get<RoleDto>(`${API_V1}/roles/${id}`),

  /** `PUT /roles/{id}/permissions` with `{ permissionCodes }`. */
  updatePermissions: (id: number, body: RoleRequest): Promise<RoleDto> =>
    put<RoleDto>(`${API_V1}/roles/${id}/permissions`, body),

  /** Full permission catalog grouped by module on the server. */
  permissions: (): Promise<PermissionDto[]> => get<PermissionDto[]>(`${API_V1}/permissions`),
};
