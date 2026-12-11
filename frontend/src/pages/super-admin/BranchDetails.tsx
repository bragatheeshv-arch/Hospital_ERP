import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  Layers,
  Mail,
  MapPin,
  Phone,
  Power,
  Users,
} from 'lucide-react';
import { API_V1, http } from '@/api/client';
import { branchesApi } from '@/services/branches';
import { usersApi } from '@/services/users';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { usePagination } from '@/hooks/usePagination';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { LoadingState } from '@/components/LoadingState';
import { PageHeader } from '@/components/PageHeader';
import { Pagination } from '@/components/Pagination';
import { ProtectedAction } from '@/components/ProtectedAction';
import { SearchBar } from '@/components/SearchBar';
import { StatusBadge } from '@/components/StatusBadge';
import type { BranchDto, DepartmentDto, UserDto } from '@/types/domain';
import { extractErrorMessage } from '@/utils/errors';
import { formatDate, formatDateTime } from '@/utils/format';
import { departmentKindLabel, useBranchOptions } from './shared';

/**
 * Branch profile for `/admin/branches/:id`.
 *
 * Backend authority (verified in `com.medicalerp.branch|department|user`):
 * - `GET    /api/v1/branches/{id}`                        -> branch
 * - `PATCH  /api/v1/branches/{id}/status` { active }      -> branch
 * - `GET    /api/v1/branches/{id}/departments`            -> DepartmentDto[]
 * - `GET    /api/v1/users?branchId={id}&page&size`        -> PageResponse<UserDto>
 *
 * Departments and assigned staff are loaded in parallel; each section keeps
 * its own permission gate so a missing read permission degrades one card
 * instead of the whole page. Nothing here renders password material:
 * `UserDto` carries no credential fields by design.
 */

function joinNonEmpty(parts: Array<string | null | undefined>, separator = ', '): string {
  const values = parts.filter((part): part is string => Boolean(part && part.trim()));
  return values.length > 0 ? values.join(separator) : '—';
}

function DetailItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm text-slate-700">{children}</dd>
    </div>
  );
}

function RoleChips({ roles }: { roles: string[] }) {
  if (roles.length === 0) return <span className="text-sm text-slate-400">—</span>;
  const visible = roles.slice(0, 3);
  return (
    <div className="flex flex-wrap gap-1">
      {visible.map((role) => (
        <span
          key={role}
          className="rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-medium text-blue-700 ring-1 ring-inset ring-blue-600/20"
        >
          {role}
        </span>
      ))}
      {roles.length > visible.length ? (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-500/20">
          +{roles.length - visible.length} more
        </span>
      ) : null}
    </div>
  );
}

export default function BranchDetails() {
  const params = useParams<{ id: string }>();
  const branchId = Number.parseInt(params.id ?? '', 10);
  const isValidId = Number.isSafeInteger(branchId) && branchId > 0;

  const { hasPermission } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();

  const canReadBranch = hasPermission('BRANCH_READ');
  const canReadDepartments = hasPermission('DEPARTMENT_READ');
  const canReadUsers = hasPermission('USER_READ');

  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [departmentSearch, setDepartmentSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const debouncedDepartmentSearch = useDebounce(departmentSearch, 300);
  const debouncedUserSearch = useDebounce(userSearch, 300);

  const branchQuery = useQuery({
    queryKey: ['super-admin', 'branch', branchId],
    queryFn: () => branchesApi.get(branchId),
    enabled: isValidId && canReadBranch,
  });

  const departmentsQuery = useQuery({
    queryKey: ['super-admin', 'departments', branchId],
    queryFn: () => http.get<DepartmentDto[]>(`${API_V1}/branches/${branchId}/departments`),
    enabled: isValidId && canReadDepartments,
  });

  const usersQuery = useQuery({
    queryKey: ['super-admin', 'users', 'branch', branchId],
    queryFn: () => usersApi.list({ branchId, page: 0, size: 100 }),
    enabled: isValidId && canReadUsers,
  });

  const branchOptionsQuery = useBranchOptions(isValidId && canReadUsers);
  const branchNameById = useMemo(() => {
    const map = new Map<number, string>();
    (branchOptionsQuery.data?.content ?? []).forEach((branch) => {
      map.set(branch.id, branch.name);
    });
    if (branchQuery.data) map.set(branchQuery.data.id, branchQuery.data.name);
    return map;
  }, [branchOptionsQuery.data, branchQuery.data]);

  const statusMutation = useMutation({
    mutationFn: (active: boolean) =>
      http.patch<BranchDto>(`${API_V1}/branches/${branchId}/status`, { active }),
    onSuccess: (branch) => {
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'branch', branchId] });
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'branches'] });
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'branch-options'] });
      push({
        type: 'success',
        message: `${branch.name} is now ${branch.active ? 'active' : 'inactive'}.`,
      });
      setStatusConfirmOpen(false);
    },
    onError: (error) => {
      push({ type: 'error', message: extractErrorMessage(error) });
      setStatusConfirmOpen(false);
    },
  });

  /* ---------------------------------------------------------------- */
  /* Departments: loaded whole (endpoint is a plain list), filtered   */
  /* and paged locally — same pattern as BranchManagement.            */
  /* ---------------------------------------------------------------- */

  const allDepartments = useMemo(
    () => departmentsQuery.data ?? [],
    [departmentsQuery.data],
  );

  const filteredDepartments = useMemo(() => {
    const term = debouncedDepartmentSearch.trim().toLowerCase();
    if (!term) return allDepartments;
    return allDepartments.filter((department) =>
      [department.name, department.code, department.kind, department.branchName ?? '']
        .join(' ')
        .toLowerCase()
        .includes(term),
    );
  }, [allDepartments, debouncedDepartmentSearch]);

  const departmentPagination = usePagination({
    initialSize: 20,
    totalElements: filteredDepartments.length,
  });
  const {
    page: departmentPage,
    size: departmentSize,
    setPage: setDepartmentPage,
    setSize: setDepartmentSize,
  } = departmentPagination;
  const departmentRows = filteredDepartments.slice(
    departmentPage * departmentSize,
    departmentPage * departmentSize + departmentSize,
  );

  useEffect(() => {
    setDepartmentPage(0);
    // setDepartmentPage is re-created when the total changes; resetting on
    // filter input only is deliberate (see BranchManagement).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedDepartmentSearch, branchId]);

  /* ---------------------------------------------------------------- */
  /* Assigned users: server-filtered by branchId, searched locally.   */
  /* ---------------------------------------------------------------- */

  const assignedUsers = useMemo(
    () => usersQuery.data?.content ?? [],
    [usersQuery.data],
  );

  const filteredUsers = useMemo(() => {
    const term = debouncedUserSearch.trim().toLowerCase();
    if (!term) return assignedUsers;
    return assignedUsers.filter((user) =>
      [
        user.fullName,
        user.email,
        user.designation ?? '',
        user.phone ?? '',
        ...user.roles,
      ]
        .join(' ')
        .toLowerCase()
        .includes(term),
    );
  }, [assignedUsers, debouncedUserSearch]);

  const userPagination = usePagination({
    initialSize: 20,
    totalElements: filteredUsers.length,
  });
  const {
    page: userPage,
    size: userSize,
    setPage: setUserPage,
    setSize: setUserSize,
  } = userPagination;
  const userRows = filteredUsers.slice(userPage * userSize, userPage * userSize + userSize);

  useEffect(() => {
    setUserPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedUserSearch, branchId]);

  const branch = branchQuery.data;
  const activeDepartments = allDepartments.filter((department) => department.active).length;
  const enabledUsers = assignedUsers.filter((user) => user.enabled).length;

  const departmentColumns: DataTableColumn<DepartmentDto>[] = [
    {
      key: 'name',
      header: 'Department',
      render: (department) => (
        <div className="min-w-0">
          <p className="font-medium text-slate-900">{department.name}</p>
          <p className="mt-0.5 font-mono text-xs text-slate-500">{department.code}</p>
        </div>
      ),
    },
    {
      key: 'kind',
      header: 'Kind',
      render: (department) => (
        <span className="text-sm text-slate-600">{departmentKindLabel(department.kind ?? '')}</span>
      ),
    },
    {
      key: 'active',
      header: 'Status',
      render: (department) => (
        <StatusBadge
          status={department.active ? 'ACTIVE' : 'INACTIVE'}
          label={department.active ? 'Active' : 'Inactive'}
        />
      ),
    },
    {
      key: 'updatedAt',
      header: 'Updated',
      render: (department) => (
        <span className="text-sm text-slate-600">{formatDate(department.updatedAt)}</span>
      ),
    },
  ];

  const userColumns: DataTableColumn<UserDto>[] = [
    {
      key: 'fullName',
      header: 'User',
      render: (user) => (
        <div className="min-w-0">
          <Link
            to={`/admin/users?branchId=${branchId}`}
            className="font-medium text-slate-900 hover:text-blue-700"
          >
            {user.fullName}
          </Link>
          <p className="mt-0.5 truncate text-xs text-slate-500">{user.email}</p>
          {user.designation ? (
            <p className="mt-0.5 truncate text-xs text-slate-400">{user.designation}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Roles',
      render: (user) => <RoleChips roles={user.roles} />,
    },
    {
      key: 'branchNames',
      header: 'Branches',
      render: (user) => (
        <div className="flex flex-wrap items-center gap-1 text-xs text-slate-600">
          {user.branchIds.length === 0 ? (
            <span className="text-slate-400">—</span>
          ) : (
            user.branchIds.map((id) => (
              <span
                key={id}
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700 ring-1 ring-inset ring-slate-500/20"
              >
                {branchNameById.get(id) ?? `Branch #${id}`}
                {user.homeBranchId === id ? (
                  <span className="font-semibold text-blue-700">Home</span>
                ) : null}
              </span>
            ))
          )}
        </div>
      ),
    },
    {
      key: 'enabled',
      header: 'Access',
      render: (user) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge
            status={user.enabled ? 'ACTIVE' : 'INACTIVE'}
            label={user.enabled ? 'Enabled' : 'Disabled'}
          />
          {user.mustChangePassword ? (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">
              Must change password
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'lastLoginAt',
      header: 'Last login',
      render: (user) => (
        <span className="text-sm text-slate-600">
          {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Never'}
        </span>
      ),
    },
  ];

  if (!isValidId) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Branch details"
          description="This branch link does not carry a valid branch id."
          breadcrumb={[
            { label: 'Administration', to: '/admin' },
            { label: 'Branches', to: '/admin/branches' },
            { label: 'Branch details' },
          ]}
        />
        <div className="card">
          <ErrorState
            title="Invalid branch id"
            message="Open a branch from the branch directory and try again."
          />
          <div className="flex justify-center pb-6">
            <Link to="/admin/branches" className="btn-secondary btn-sm">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to branches
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={branch ? branch.name : 'Branch details'}
        description={
          branch
            ? `${branch.code} · ${branch.organizationName ?? 'This organization'}`
            : 'Branch profile, departments and assigned staff.'
        }
        breadcrumb={[
          { label: 'Administration', to: '/admin' },
          { label: 'Branches', to: '/admin/branches' },
          { label: branch ? branch.code : 'Branch details' },
        ]}
        actions={
          <>
            <Link to="/admin/branches" className="btn-secondary">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              All branches
            </Link>
            {branch ? (
              <ProtectedAction permission="BRANCH_WRITE">
                <button
                  type="button"
                  className={branch.active ? 'btn-secondary' : 'btn-primary'}
                  onClick={() => setStatusConfirmOpen(true)}
                >
                  <Power className="h-4 w-4" aria-hidden="true" />
                  {branch.active ? 'Deactivate' : 'Activate'}
                </button>
              </ProtectedAction>
            ) : null}
          </>
        }
      />

      {!canReadBranch ? (
        <div className="card">
          <EmptyState
            title="Branch access required"
            description="Your account does not carry the BRANCH_READ permission."
          />
        </div>
      ) : branchQuery.isLoading ? (
        <div className="card p-5">
          <LoadingState label="Loading branch" rows={5} />
        </div>
      ) : branchQuery.isError || !branch ? (
        <div className="card">
          <ErrorState
            title="Could not load this branch"
            message={extractErrorMessage(branchQuery.error)}
            onRetry={() => branchQuery.refetch()}
          />
        </div>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-3">
            <section className="card xl:col-span-2" aria-labelledby="branch-profile-heading">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#0f172a] text-white">
                    <Building2 className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 id="branch-profile-heading" className="text-sm font-semibold text-slate-900">
                      {branch.name}
                    </h2>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">{branch.code}</p>
                  </div>
                </div>
                <StatusBadge
                  status={branch.active ? 'ACTIVE' : 'INACTIVE'}
                  label={branch.active ? 'Active' : 'Inactive'}
                />
              </div>

              <div className="p-5">
                <dl className="grid gap-5 sm:grid-cols-2">
                  <DetailItem label="Organization">
                    {branch.organizationName ?? `Organization #${branch.organizationId}`}
                  </DetailItem>
                  <DetailItem label="Branch code">
                    <span className="font-mono text-xs">{branch.code}</span>
                  </DetailItem>
                  <DetailItem label="Address">
                    <span className="inline-flex items-start gap-1.5">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                      <span>
                        {branch.address ?? '—'}
                        <br />
                        <span className="text-slate-500">
                          {joinNonEmpty([branch.city, branch.state, branch.postalCode])}
                        </span>
                      </span>
                    </span>
                  </DetailItem>
                  <DetailItem label="Timezone">{branch.timezone || '—'}</DetailItem>
                  <DetailItem label="Contact number">
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {branch.contactNumber ?? '—'}
                    </span>
                  </DetailItem>
                  <DetailItem label="Email">
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {branch.email ?? '—'}
                    </span>
                  </DetailItem>
                  <DetailItem label="Created">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {formatDateTime(branch.createdAt)}
                    </span>
                  </DetailItem>
                  <DetailItem label="Last updated">{formatDateTime(branch.updatedAt)}</DetailItem>
                </dl>

                <p className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-500">
                  Contact, address and timezone edits are made from the branch directory. This
                  page is the read view for the branch, its departments and its assigned staff.
                </p>
              </div>
            </section>

            <aside className="space-y-4" aria-label="Branch summary">
              <div className="card p-5">
                <h2 className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Departments
                </h2>
                <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
                  {departmentsQuery.isLoading ? '—' : activeDepartments}
                  <span className="ml-1 text-sm font-normal text-slate-500">
                    of {allDepartments.length} active
                  </span>
                </p>
                <Link
                  to={`/admin/departments?branchId=${branch.id}`}
                  className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                >
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  Manage departments
                </Link>
              </div>

              <div className="card p-5">
                <h2 className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Assigned staff
                </h2>
                <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
                  {usersQuery.isLoading ? '—' : (usersQuery.data?.totalElements ?? assignedUsers.length)}
                  <span className="ml-1 text-sm font-normal text-slate-500">
                    · {usersQuery.isLoading ? '—' : enabledUsers} enabled
                  </span>
                </p>
                <Link
                  to={`/admin/users?branchId=${branch.id}`}
                  className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                >
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  Manage users
                </Link>
              </div>

              <div className="card p-5">
                <h2 className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Activation
                </h2>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-sm text-slate-600">Branch status</span>
                  <StatusBadge
                    status={branch.active ? 'ACTIVE' : 'INACTIVE'}
                    label={branch.active ? 'Active' : 'Inactive'}
                  />
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-500">
                  {branch.active
                    ? 'Visible in branch pickers; assigned staff can sign in against it.'
                    : 'Hidden from branch pickers; no new activity can be recorded against it.'}
                </p>
              </div>
            </aside>
          </div>

          <section className="space-y-3" aria-labelledby="branch-departments-heading">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="branch-departments-heading" className="text-sm font-semibold text-slate-900">
                  Departments in this branch
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Clinical, pharmacy, laboratory and administrative units at {branch.name}.
                </p>
              </div>
              <div className="w-full max-w-xs">
                <SearchBar
                  value={departmentSearch}
                  onChange={setDepartmentSearch}
                  placeholder="Search departments…"
                />
              </div>
            </div>

            {canReadDepartments ? (
              <div className="space-y-3">
                <DataTable<DepartmentDto>
                  columns={departmentColumns}
                  data={departmentRows}
                  rowKey={(department) => department.id}
                  loading={departmentsQuery.isLoading}
                  error={
                    departmentsQuery.isError
                      ? extractErrorMessage(departmentsQuery.error)
                      : null
                  }
                  onRetry={() => departmentsQuery.refetch()}
                  emptyMessage="No departments found"
                  emptyDescription="Departments created for this branch will appear here."
                />
                <Pagination
                  page={departmentPage}
                  size={departmentSize}
                  totalElements={filteredDepartments.length}
                  totalPages={Math.max(1, Math.ceil(filteredDepartments.length / departmentSize))}
                  onPageChange={setDepartmentPage}
                  onSizeChange={setDepartmentSize}
                />
              </div>
            ) : (
              <div className="card">
                <EmptyState
                  title="Department access required"
                  description="Your account does not carry the DEPARTMENT_READ permission."
                />
              </div>
            )}
          </section>

          <section className="space-y-3" aria-labelledby="branch-users-heading">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="branch-users-heading" className="text-sm font-semibold text-slate-900">
                  Users assigned to this branch
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Staff with an active assignment (or home branch) at {branch.name}.
                  {(usersQuery.data?.totalElements ?? 0) > 100
                    ? ' The first 100 assigned users are loaded on this page.'
                    : ''}
                </p>
              </div>
              <div className="w-full max-w-xs">
                <SearchBar value={userSearch} onChange={setUserSearch} placeholder="Search users…" />
              </div>
            </div>

            {canReadUsers ? (
              <div className="space-y-3">
                <DataTable<UserDto>
                  columns={userColumns}
                  data={userRows}
                  rowKey={(user) => user.id}
                  loading={usersQuery.isLoading}
                  error={usersQuery.isError ? extractErrorMessage(usersQuery.error) : null}
                  onRetry={() => usersQuery.refetch()}
                  emptyMessage="No users assigned"
                  emptyDescription="Assign staff from Users & access and they will appear here."
                />
                <Pagination
                  page={userPage}
                  size={userSize}
                  totalElements={filteredUsers.length}
                  totalPages={Math.max(1, Math.ceil(filteredUsers.length / userSize))}
                  onPageChange={setUserPage}
                  onSizeChange={setUserSize}
                />
              </div>
            ) : (
              <div className="card">
                <EmptyState
                  title="User access required"
                  description="Your account does not carry the USER_READ permission."
                />
              </div>
            )}
          </section>
        </>
      )}

      <ConfirmationDialog
        open={statusConfirmOpen}
        onClose={() => setStatusConfirmOpen(false)}
        onConfirm={() => {
          if (branch) statusMutation.mutate(!branch.active);
        }}
        title={branch?.active ? 'Deactivate branch' : 'Activate branch'}
        message={
          branch
            ? branch.active
              ? `Deactivate ${branch.name} (${branch.code})? It will disappear from branch pickers and no new activity can be recorded against it.`
              : `Activate ${branch.name} (${branch.code})? Staff assigned to this branch regain access immediately.`
            : ''
        }
        confirmLabel={branch?.active ? 'Deactivate' : 'Activate'}
        destructive={Boolean(branch?.active)}
        loading={statusMutation.isPending}
      />
    </div>
  );
}
