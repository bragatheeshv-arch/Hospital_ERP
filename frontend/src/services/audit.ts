import { API_V1, get } from '@/api/client';
import type { AuditLogDto, AuditLogParams, PageResponse } from '@/types/domain';

const AUDIT_LOGS = `${API_V1}/audit-logs`;

/** `/api/v1/audit-logs` — append-only audit query surface. */
export function listAuditLogs(params: AuditLogParams = {}): Promise<PageResponse<AuditLogDto>> {
  return get<PageResponse<AuditLogDto>>(AUDIT_LOGS, { params });
}

export const auditApi = {
  listAuditLogs,
};
