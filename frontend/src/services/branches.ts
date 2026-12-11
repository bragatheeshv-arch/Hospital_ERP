import { API_V1, get, patch, post, put } from '@/api/client';
import type {
  BranchDto,
  BranchRequest,
  BranchStatusRequest,
  BranchSummaryDto,
  PageQuery,
  PageResponse,
} from '@/types/domain';

export interface BranchListParams extends PageQuery {
  active?: boolean;
}

/** `/api/v1/branches` — branch directory and the caller's accessible set. */
export const branchesApi = {
  list: (params?: BranchListParams): Promise<PageResponse<BranchDto>> =>
    get<PageResponse<BranchDto>>(`${API_V1}/branches`, { params }),

  /** Summary-shaped rows (`BranchSummaryDto`), not full `BranchDto`s. */
  accessible: (): Promise<BranchSummaryDto[]> =>
    get<BranchSummaryDto[]>(`${API_V1}/branches/accessible`),

  get: (id: number): Promise<BranchDto> => get<BranchDto>(`${API_V1}/branches/${id}`),

  create: (body: BranchRequest): Promise<BranchDto> =>
    post<BranchDto>(`${API_V1}/branches`, body),

  update: (id: number, body: Partial<BranchRequest>): Promise<BranchDto> =>
    put<BranchDto>(`${API_V1}/branches/${id}`, body),

  setStatus: (id: number, body: BranchStatusRequest): Promise<BranchDto> =>
    patch<BranchDto>(`${API_V1}/branches/${id}/status`, body),
};
