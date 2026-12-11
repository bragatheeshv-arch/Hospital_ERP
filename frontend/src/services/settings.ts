import { API_V1, get, put } from '@/api/client';
import type { SettingDto, SettingUpdateRequest } from '@/types/domain';

const SETTINGS = `${API_V1}/settings`;

/** `GET /api/v1/settings` — bare list, no query params. */
export function listSettings(): Promise<SettingDto[]> {
  return get<SettingDto[]>(SETTINGS);
}

/**
 * Settings are addressed by their stable `key`: `PUT /settings/{key}`.
 * The DTO carries no numeric id.
 */
export function updateSetting(key: string, body: SettingUpdateRequest): Promise<SettingDto> {
  return put<SettingDto>(`${SETTINGS}/${encodeURIComponent(key)}`, body);
}

export const settingsApi = {
  listSettings,
  updateSetting,
};
