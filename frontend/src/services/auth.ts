import { API_V1, get, post } from '@/api/client';
import type { ChangePasswordRequest } from '@/types/domain';
import type { LoginRequest, LoginResponse, UserSession } from '@/types/api';

/** `/api/v1/auth` — session lifecycle. */
export const authApi = {
  login: (body: LoginRequest): Promise<LoginResponse> =>
    post<LoginResponse>(`${API_V1}/auth/login`, body),

  refresh: (): Promise<LoginResponse> => post<LoginResponse>(`${API_V1}/auth/refresh`),

  logout: (): Promise<void> => post<void>(`${API_V1}/auth/logout`),

  me: (): Promise<UserSession> => get<UserSession>(`${API_V1}/auth/me`),

  changePassword: (body: ChangePasswordRequest): Promise<void> =>
    post<void>(`${API_V1}/auth/change-password`, body),
};

export type { ChangePasswordRequest, UserSession };
