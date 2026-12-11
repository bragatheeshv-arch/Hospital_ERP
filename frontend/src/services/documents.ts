import { API_V1, del, download, get, post } from '@/api/client';
import type {
  DocumentDto,
  DocumentListParams,
  DocumentUploadMeta,
  PageResponse,
} from '@/types/domain';

const DOCUMENTS = `${API_V1}/documents`;

/** `/api/v1/documents` — metadata CRUD + binary transfer. */
export function listDocuments(
  params: DocumentListParams = {},
): Promise<PageResponse<DocumentDto>> {
  return get<PageResponse<DocumentDto>>(DOCUMENTS, { params });
}

/**
 * Multipart upload. Required parts: `file`, `entityType`, `category`;
 * optional: `entityId`, `branchId`. (There is no `ownerType`/`description` part.)
 */
export function uploadDocument(meta: DocumentUploadMeta): Promise<DocumentDto> {
  const form = new FormData();
  form.append('file', meta.file);
  form.append('entityType', meta.entityType);
  form.append('category', meta.category);
  if (meta.entityId !== undefined) form.append('entityId', String(meta.entityId));
  if (meta.branchId !== undefined) form.append('branchId', String(meta.branchId));

  return post<DocumentDto>(DOCUMENTS, form);
}

export function downloadDocument(id: number): Promise<Blob> {
  return download(`${DOCUMENTS}/${id}/download`);
}

export function deleteDocument(id: number): Promise<void> {
  return del<void>(`${DOCUMENTS}/${id}`);
}

export const documentsApi = {
  listDocuments,
  uploadDocument,
  downloadDocument,
  deleteDocument,
};
