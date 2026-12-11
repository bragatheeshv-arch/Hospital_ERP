import { API_V1, get, patch, post, put } from '@/api/client';
import type {
  AssignBranchesRequest,
  AssignRolesRequest,
  CreateUserRequest,
  PageResponse,
  UpdateUserRequest,
  UserBranchAssignmentDto,
  UserDto,
  UserListParams,
  UserStatusRequest,
} from '@/types/domain';

/** `/api/v1/users` — staff accounts inside the caller's organization. */
export const usersApi = {
  list: (params?: UserListParams): Promise<PageResponse<UserDto>> =>
    get<PageResponse<UserDto>>(`${API_V1}/users`, { params }),

  get: (id: number): Promise<UserDto> => get<UserDto>(`${API_V1}/users/${id}`),

  create: (body: CreateUserRequest): Promise<UserDto> =>
    post<UserDto>(`${API_V1}/users`, body),

  update: (id: number, body: UpdateUserRequest): Promise<UserDto> =>
    put<UserDto>(`${API_V1}/users/${id}`, body),

  /** `PATCH /users/{id}/status` with `{ enabled }` — there is no `/enabled` subpath. */
  setEnabled: (id: number, body: UserStatusRequest): Promise<UserDto> =>
    patch<UserDto>(`${API_V1}/users/${id}/status`, body),

  assignRoles: (id: number, body: AssignRolesRequest): Promise<UserDto> =>
    put<UserDto>(`${API_V1}/users/${id}/roles`, body),

  assignBranches: (id: number, body: AssignBranchesRequest): Promise<UserDto> =>
    put<UserDto>(`${API_V1}/users/${id}/branches`, body),

  branches: (id: number): Promise<UserBranchAssignmentDto[]> =>
    get<UserBranchAssignmentDto[]>(`${API_V1}/users/${id}/branches`),
};
