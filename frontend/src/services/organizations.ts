import { API_V1, get, post, put } from '@/api/client';
import type { OrganizationDto, OrganizationRequest, PageQuery } from '@/types/domain';

export interface OrganizationListParams extends PageQuery {
  active?: boolean;
}

/** `/api/v1/organizations` — platform-level tenants (SUPER_ADMIN territory). */
export const organizationsApi = {
  /** Bare list — `GET /organizations` is not paged. */
  list: (): Promise<OrganizationDto[]> => get<OrganizationDto[]>(`${API_V1}/organizations`),

  /** The caller's own organization (`GET /organizations/current`). */
  current: (): Promise<OrganizationDto> => get<OrganizationDto>(`${API_V1}/organizations/current`),

  get: (id: number): Promise<OrganizationDto> =>
    get<OrganizationDto>(`${API_V1}/organizations/${id}`),

  create: (body: OrganizationRequest): Promise<OrganizationDto> =>
    post<OrganizationDto>(`${API_V1}/organizations`, body),

  update: (id: number, body: Partial<OrganizationRequest>): Promise<OrganizationDto> =>
    put<OrganizationDto>(`${API_V1}/organizations/${id}`, body),
};
