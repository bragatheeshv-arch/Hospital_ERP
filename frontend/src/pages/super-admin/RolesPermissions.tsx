import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Lock, Pencil, ShieldCheck } from 'lucide-react';
import { API_V1, http } from '@/api/client';
import { rolesApi } from '@/services/roles';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { DashboardCard } from '@/components/DashboardCard';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { FilterPanel } from '@/components/FilterPanel';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { SearchBar } from '@/components/SearchBar';
import type { PermissionDto } from '@/types/domain';
import { extractErrorMessage } from '@/utils/errors';
import { formatNumber, humanize } from '@/utils/format';

/**
 * RBAC administration.
 *
 * Backend contract (`RoleController` / `RoleService`):
 * - `GET  /api/v1/roles`        -> plain array of roles (each carrying its
 *   permission objects), ordered by code.
 * - `GET  /api/v1/permissions`  -> permission catalog ordered by module/code.
 * - `PUT  /api/v1/roles/{id}/permissions` with `{ permissionCodes }`
 *   (`ROLE_WRITE` required) replaces the role's permission set wholesale.
 *
 * Guard rules mirrored from `RoleService.updatePermissions`: the
 * `SUPER_ADMIN` role can only be changed by a caller who also holds the
 * `SUPER_ADMIN` role, and it must never be emptied. Other system roles stay
 * editable (that endpoint is the only write path and it accepts them); they
 * are labelled "System" and every save is audited server-side as
 * `ROLE_CHANGED`.
 */

interface RoleRecord {
  id: number;
  code: string;
  name: string;
  description: string | null;
  systemRole: boolean;
  permissions: PermissionDto[];
}

const PREVIEW_COUNT = 3;

export default function RolesPermissions() {
  const { hasPermission, hasRole } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const canRead = hasPermission('ROLE_READ');
  const canWrite = hasPermission('ROLE_WRITE');
  const isSuperAdmin = hasRole('SUPER_ADMIN');

  const [search, setSearch] = useState('');
  const [matrixRole, setMatrixRole] = useState<RoleRecord | null>(null);
  const [matrixReadOnly, setMatrixReadOnly] = useState(true);
  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(new Set());
  const [permissionSearch, setPermissionSearch] = useState('');

  const rolesQuery = useQuery({
    queryKey: ['super-admin', 'roles'],
    queryFn: () => http.get<RoleRecord[]>(`${API_V1}/roles`),
    enabled: canRead,
  });

  const permissionsQuery = useQuery({
    queryKey: ['super-admin', 'permissions'],
    queryFn: () => rolesApi.permissions(),
    enabled: canRead,
  });

  const roles = useMemo(() => {
    const all = rolesQuery.data ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return all;
    return all.filter((role) =>
      [role.name, role.code, role.description ?? ''].some((field) =>
        field.toLowerCase().includes(term),
      ),
    );
  }, [rolesQuery.data, search]);

  const catalogByModule = useMemo(() => {
    const grouped = new Map<string, PermissionDto[]>();
    for (const permission of permissionsQuery.data ?? []) {
      const module = permission.module || 'Other';
      const bucket = grouped.get(module);
      if (bucket) bucket.push(permission);
      else grouped.set(module, [permission]);
    }
    return [...grouped.entries()]
      .map(([module, items]) => ({ module, items }))
      .sort((a, b) => a.module.localeCompare(b.module));
  }, [permissionsQuery.data]);

  const visibleModules = useMemo(() => {
    const term = permissionSearch.trim().toLowerCase();
    if (!term) return catalogByModule;
    return catalogByModule
      .map((group) => ({
        module: group.module,
        items: group.items.filter((permission) =>
          [permission.code, permission.description ?? ''].some((field) =>
            field.toLowerCase().includes(term),
          ),
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [catalogByModule, permissionSearch]);

  const isSuperAdminRole = matrixRole?.code === 'SUPER_ADMIN';
  const lockedRole = Boolean(matrixRole && isSuperAdminRole && !isSuperAdmin);

  const saveMutation = useMutation({
    mutationFn: (variables: { id: number; permissionCodes: string[] }) =>
      http.put<RoleRecord>(`${API_V1}/roles/${variables.id}/permissions`, {
        permissionCodes: variables.permissionCodes,
      }),
    onSuccess: (role) => {
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'roles'] });
      push({
        type: 'success',
        message: `${role.name} now holds ${role.permissions.length} permission${
          role.permissions.length === 1 ? '' : 's'
        }.`,
      });
      setMatrixRole(null);
    },
    onError: (error) => {
      push({ type: 'error', message: extractErrorMessage(error) });
    },
  });

  function canEditRole(role: RoleRecord): boolean {
    if (!canWrite) return false;
    if (role.code === 'SUPER_ADMIN' && !isSuperAdmin) return false;
    return true;
  }

  function openMatrix(role: RoleRecord, readOnly: boolean) {
    setMatrixRole(role);
    setMatrixReadOnly(readOnly);
    setSelectedCodes(new Set(role.permissions.map((permission) => permission.code)));
    setPermissionSearch('');
  }

  function closeMatrix() {
    setMatrixRole(null);
    setPermissionSearch('');
  }

  function togglePermission(code: string, checked: boolean) {
    setSelectedCodes((current) => {
      const next = new Set(current);
      if (checked) next.add(code);
      else next.delete(code);
      return next;
    });
  }

  function setModuleSelection(items: PermissionDto[], checked: boolean) {
    setSelectedCodes((current) => {
      const next = new Set(current);
      items.forEach((permission) => {
        if (checked) next.add(permission.code);
        else next.delete(permission.code);
      });
      return next;
    });
  }

  function savePermissions() {
    if (!matrixRole || matrixReadOnly || lockedRole) return;
    if (isSuperAdminRole && selectedCodes.size === 0) {
      push({ type: 'error', message: 'SUPER_ADMIN must retain at least one permission.' });
      return;
    }
    saveMutation.mutate({ id: matrixRole.id, permissionCodes: [...selectedCodes] });
  }

  const columns: DataTableColumn<RoleRecord>[] = [
    {
      key: 'name',
      header: 'Role',
      render: (role) => (
        <div className="min-w-0">
          <p className="font-medium text-slate-900">{role.name}</p>
          <p className="mt-0.5 font-mono text-xs text-slate-500">{role.code}</p>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      render: (role) => (
        <span className="text-sm text-slate-600">{role.description ?? '—'}</span>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (role) =>
        role.systemRole ? (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-500/20">
            System role
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-600/20">
            Custom role
          </span>
        ),
    },
    {
      key: 'permissions',
      header: 'Permissions',
      render: (role) => (
        <div className="min-w-0">
          <span className="text-sm font-medium tabular-nums text-slate-900">
            {formatNumber(role.permissions.length)}
          </span>
          {role.permissions.length > 0 ? (
            <p className="mt-1 flex flex-wrap gap-1">
              {role.permissions.slice(0, PREVIEW_COUNT).map((permission) => (
                <span
                  key={permission.id}
                  className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600"
                >
                  {permission.code}
                </span>
              ))}
              {role.permissions.length > PREVIEW_COUNT ? (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
                  +{role.permissions.length - PREVIEW_COUNT} more
                </span>
              ) : null}
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-slate-400">None granted</p>
          )}
        </div>
      ),
    },
  ];

  const systemRoleCount = (rolesQuery.data ?? []).filter((role) => role.systemRole).length;
  const customRoleCount = (rolesQuery.data ?? []).length - systemRoleCount;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Roles & permissions"
        description="Role catalogue and the permission matrix behind every account."
        breadcrumb={[{ label: 'Administration', to: '/admin' }, { label: 'Roles & permissions' }]}
      />

      {!canRead ? (
        <div className="card">
          <EmptyState
            title="Role access required"
            description="Your account does not carry the ROLE_READ permission."
          />
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <DashboardCard
              title="Roles"
              value={rolesQuery.data ? formatNumber(rolesQuery.data.length) : '—'}
              hint="Defined on this platform"
              icon={ShieldCheck}
              tone="info"
              loading={rolesQuery.isLoading}
            />
            <DashboardCard
              title="System roles"
              value={rolesQuery.data ? formatNumber(systemRoleCount) : '—'}
              hint="Seeded by the platform"
              icon={ShieldCheck}
              loading={rolesQuery.isLoading}
            />
            <DashboardCard
              title="Custom roles"
              value={rolesQuery.data ? formatNumber(customRoleCount) : '—'}
              hint="Organization-defined roles"
              icon={ShieldCheck}
              loading={rolesQuery.isLoading}
            />
            <DashboardCard
              title="Permissions in catalog"
              value={
                permissionsQuery.data ? formatNumber(permissionsQuery.data.length) : '—'
              }
              hint="Grantable permission codes"
              icon={ShieldCheck}
              loading={permissionsQuery.isLoading}
            />
          </div>

          <FilterPanel
            onReset={() => {
              setSearch('');
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2 lg:col-span-1">
                <SearchBar
                  value={search}
                  onChange={setSearch}
                  placeholder="Search name, code or description…"
                />
              </div>
            </div>
          </FilterPanel>

          <DataTable<RoleRecord>
            columns={columns}
            data={roles}
            rowKey={(role) => role.id}
            loading={rolesQuery.isLoading}
            error={rolesQuery.isError ? extractErrorMessage(rolesQuery.error) : null}
            onRetry={() => rolesQuery.refetch()}
            emptyMessage="No roles found"
            emptyDescription="Adjust the search, or check back once roles are seeded."
            onRowClick={(role) => openMatrix(role, !canEditRole(role))}
            actions={(role) =>
              canEditRole(role) ? (
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={(event) => {
                      event.stopPropagation();
                      openMatrix(role, true);
                    }}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    View
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={(event) => {
                      event.stopPropagation();
                      openMatrix(role, false);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit permissions
                  </button>
                </div>
              ) : role.code === 'SUPER_ADMIN' && canWrite ? (
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={(event) => {
                      event.stopPropagation();
                      openMatrix(role, true);
                    }}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    View
                  </button>
                  <span
                    className="inline-flex items-center gap-1 px-2 text-xs font-medium text-slate-400"
                    title="Only a super administrator may change the SUPER_ADMIN role"
                  >
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    Locked
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={(event) => {
                    event.stopPropagation();
                    openMatrix(role, true);
                  }}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  View
                </button>
              )
            }
          />

          <section aria-labelledby="permission-catalog-heading" className="space-y-3">
            <div>
              <h2
                id="permission-catalog-heading"
                className="text-sm font-semibold text-slate-900"
              >
                Permission catalog
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Every grantable code, grouped by module as served by the backend.
              </p>
            </div>

            {permissionsQuery.isLoading ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div key={index} className="card space-y-2 p-4">
                    <div className="skeleton h-4 w-1/3 motion-reduce:animate-none" />
                    <div className="skeleton h-4 w-2/3 motion-reduce:animate-none" />
                    <div className="skeleton h-4 w-1/2 motion-reduce:animate-none" />
                  </div>
                ))}
              </div>
            ) : permissionsQuery.isError ? (
              <div className="card">
                <ErrorState
                  title="Could not load the permission catalog"
                  message={extractErrorMessage(permissionsQuery.error)}
                  onRetry={() => permissionsQuery.refetch()}
                />
              </div>
            ) : catalogByModule.length === 0 ? (
              <div className="card">
                <EmptyState
                  title="No permissions in the catalog"
                  description="Permission codes seeded on the platform will be grouped here."
                />
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {catalogByModule.map((group) => (
                  <section key={group.module} className="card p-4" aria-label={group.module}>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        {humanize(group.module)}
                      </h3>
                      <span className="text-xs tabular-nums text-slate-500">
                        {group.items.length}
                      </span>
                    </div>
                    <ul className="mt-3 space-y-2">
                      {group.items.map((permission) => (
                        <li key={permission.id} className="min-w-0">
                          <span className="font-mono text-xs font-medium text-slate-800">
                            {permission.code}
                          </span>
                          {permission.description ? (
                            <span className="block truncate text-xs text-slate-500" title={permission.description}>
                              {permission.description}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <Modal
        open={Boolean(matrixRole)}
        onClose={closeMatrix}
        title={matrixRole ? `Permissions — ${matrixRole.name}` : 'Permissions'}
        description={
          lockedRole
            ? 'This role can only be changed by a super administrator. The matrix below is read-only.'
            : matrixReadOnly
              ? 'Read-only view of the permissions granted to this role.'
              : 'Tick the permissions this role should hold. Saving replaces the current set.'
        }
        size="xl"
        footer={
          <>
            <span className="mr-auto text-xs tabular-nums text-slate-500">
              {selectedCodes.size} of {permissionsQuery.data?.length ?? 0} selected
            </span>
            <button type="button" className="btn-secondary" onClick={closeMatrix}>
              Close
            </button>
            {!matrixReadOnly && !lockedRole ? (
              <button
                type="button"
                className="btn-primary"
                onClick={savePermissions}
                disabled={saveMutation.isPending || permissionsQuery.isLoading}
              >
                {saveMutation.isPending ? 'Saving…' : 'Save permissions'}
              </button>
            ) : null}
          </>
        }
      >
        {matrixRole ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-slate-600">{matrixRole.code}</span>
              {matrixRole.systemRole ? (
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-500/20">
                  System role
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-600/20">
                  Custom role
                </span>
              )}
              {lockedRole ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  Locked for this account
                </span>
              ) : null}
            </div>

            {isSuperAdminRole && !lockedRole ? (
              <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                SUPER_ADMIN must retain at least one permission — the backend rejects an
                empty set.
              </p>
            ) : null}

            <SearchBar
              value={permissionSearch}
              onChange={setPermissionSearch}
              placeholder="Filter by permission code or description…"
            />

            {permissionsQuery.isLoading ? (
              <div className="space-y-2" aria-hidden="true">
                <div className="skeleton h-4 w-1/4 motion-reduce:animate-none" />
                <div className="skeleton h-16 w-full motion-reduce:animate-none" />
                <div className="skeleton h-16 w-full motion-reduce:animate-none" />
              </div>
            ) : permissionsQuery.isError ? (
              <ErrorState
                title="Could not load permissions"
                message={extractErrorMessage(permissionsQuery.error)}
                onRetry={() => permissionsQuery.refetch()}
              />
            ) : visibleModules.length === 0 ? (
              <EmptyState
                title="No permissions match"
                description="Clear the filter to see the full catalog."
              />
            ) : (
              visibleModules.map((group) => {
                const allSelected = group.items.every((permission) =>
                  selectedCodes.has(permission.code),
                );
                const someSelected = group.items.some((permission) =>
                  selectedCodes.has(permission.code),
                );
                const selectedInModule = group.items.filter((permission) =>
                  selectedCodes.has(permission.code),
                ).length;
                const groupCheckboxId = `module-${group.module}`;

                return (
                  <fieldset
                    key={group.module}
                    className="rounded-lg border border-slate-200"
                    disabled={matrixReadOnly || lockedRole}
                  >
                    <legend className="sr-only">
                      {humanize(group.module)} permissions
                    </legend>
                    <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          id={groupCheckboxId}
                          type="checkbox"
                          checked={allSelected}
                          disabled={matrixReadOnly || lockedRole}
                          ref={(element: HTMLInputElement | null) => {
                            if (element) element.indeterminate = someSelected && !allSelected;
                          }}
                          onChange={(event) =>
                            setModuleSelection(group.items, event.target.checked)
                          }
                          className="h-4 w-4 rounded border-slate-300 accent-blue-600"
                        />
                        <label
                          htmlFor={groupCheckboxId}
                          className="text-sm font-semibold text-slate-900"
                        >
                          {humanize(group.module)}
                        </label>
                      </div>
                      <span className="text-xs tabular-nums text-slate-500">
                        {selectedInModule} of {group.items.length} selected
                      </span>
                      {!matrixReadOnly && !lockedRole ? (
                        <span className="ml-auto flex gap-1">
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => setModuleSelection(group.items, true)}
                          >
                            Select all
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => setModuleSelection(group.items, false)}
                          >
                            Clear
                          </button>
                        </span>
                      ) : null}
                    </div>

                    <div className="grid gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-2">
                      {group.items.map((permission) => {
                        const inputId = `perm-${permission.code}`;
                        return (
                          <div key={permission.id} className="flex items-start gap-2">
                            <input
                              id={inputId}
                              type="checkbox"
                              checked={selectedCodes.has(permission.code)}
                              disabled={matrixReadOnly || lockedRole}
                              onChange={(event) =>
                                togglePermission(permission.code, event.target.checked)
                              }
                              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-blue-600"
                            />
                            <label htmlFor={inputId} className="min-w-0">
                              <span className="font-mono text-xs font-medium text-slate-800">
                                {permission.code}
                              </span>
                              {permission.description ? (
                                <span className="block text-xs text-slate-500">
                                  {permission.description}
                                </span>
                              ) : null}
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  </fieldset>
                );
              })
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
