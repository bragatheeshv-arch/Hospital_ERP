import { useQuery } from '@tanstack/react-query';
import { API_V1, http } from '@/api/client';
import type { FormSelectOption } from '@/components/FormSelect';
import type { PageResponse } from '@/types/api';
import type { BranchDto } from '@/types/domain';

/**
 * Small, page-local helpers shared by the super-admin surfaces.
 *
 * Everything here is transport-facing glue: option lists, date/CSV helpers and
 * the query keys that the pages invalidate. Components stay in
 * `src/components`; these helpers never render UI.
 */

/* ------------------------------------------------------------------ */
/* Query keys                                                          */
/* ------------------------------------------------------------------ */

export const BRANCH_OPTIONS_KEY = ['super-admin', 'branch-options'] as const;
export const ROLE_OPTIONS_KEY = ['super-admin', 'role-options'] as const;

/* ------------------------------------------------------------------ */
/* Option sources                                                      */
/* ------------------------------------------------------------------ */

/**
 * One page of branches (the backend caps `size`), used to populate filters and
 * pickers. `GET /branches` is already scoped to the caller's organization.
 */
export function useBranchOptions(enabled = true) {
  return useQuery({
    queryKey: BRANCH_OPTIONS_KEY,
    queryFn: () =>
      http.get<PageResponse<BranchDto>>(`${API_V1}/branches`, {
        params: { page: 0, size: 100 },
      }),
    enabled,
    staleTime: 60_000,
  });
}

export function toBranchOptions(branches: readonly BranchDto[] | undefined): FormSelectOption[] {
  return (branches ?? []).map((branch) => ({
    value: branch.id,
    label: branch.code ? `${branch.name} (${branch.code})` : branch.name,
  }));
}

export interface RoleOption {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  systemRole: boolean;
}

/** `GET /roles` returns the full catalogue as a plain array. */
export function useRoleOptions(enabled = true) {
  return useQuery({
    queryKey: ROLE_OPTIONS_KEY,
    queryFn: () => http.get<RoleOption[]>(`${API_V1}/roles`),
    enabled,
    staleTime: 60_000,
  });
}

export function toRoleOptions(roles: readonly RoleOption[] | undefined): FormSelectOption[] {
  return (roles ?? []).map((role) => ({
    value: role.code,
    label: `${role.name} (${role.code})`,
  }));
}

/** Department kinds the branch module understands today. */
export const DEPARTMENT_KINDS = [
  'CLINICAL',
  'LABORATORY',
  'PHARMACY',
  'RADIOLOGY',
  'ADMINISTRATION',
  'FINANCE',
  'HR',
  'OTHER',
] as const;

export function departmentKindLabel(kind: string): string {
  const words = kind.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function toDepartmentKindOptions(): FormSelectOption[] {
  return DEPARTMENT_KINDS.map((kind) => ({ value: kind, label: departmentKindLabel(kind) }));
}

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

/** `2026-03` -> `Mar 2026`; unknown shapes pass through untouched. */
export function formatMonthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  if (Number.isNaN(date.getTime())) return month;
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

/** Start of the picked day as a UTC instant (audit-log `from` param). */
export function dayStartIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** End of the picked day as a UTC instant (audit-log `to` param). */
export function dayEndIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T23:59:59.999`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Inclusive month span between two `yyyy-MM-dd` inputs, clamped to 1..24. */
export function monthsInRange(from: string, to: string): number {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 12;
  const months =
    (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1;
  return Math.min(24, Math.max(1, months));
}

/* ------------------------------------------------------------------ */
/* CSV export (client-side, from rows already loaded)                  */
/* ------------------------------------------------------------------ */

export interface CsvColumn<T> {
  label: string;
  value: (row: T) => string | number | null | undefined;
}

function escapeCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  return `"${String(raw).replace(/"/g, '""')}"`;
}

export function buildCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const header = columns.map((column) => escapeCell(column.label)).join(',');
  const body = rows.map((row) =>
    columns.map((column) => escapeCell(column.value(row))).join(','),
  );
  return [header, ...body].join('\r\n');
}

/** Triggers a browser download with an Excel-friendly UTF-8 BOM. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
