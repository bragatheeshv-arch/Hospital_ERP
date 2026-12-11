import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { KeyRound, Pencil, Plus, Power, ShieldCheck } from 'lucide-react';
import { API_V1, http } from '@/api/client';
import { usersApi } from '@/services/users';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { FilterPanel } from '@/components/FilterPanel';
import { FormInput } from '@/components/FormInput';
import { FormSelect } from '@/components/FormSelect';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { Pagination } from '@/components/Pagination';
import { ProtectedAction } from '@/components/ProtectedAction';
import { SearchBar } from '@/components/SearchBar';
import { StatusBadge } from '@/components/StatusBadge';
import type { UserDto } from '@/types/domain';
import { optionalIdSchema } from '@/validations/common';
import { userSchema } from '@/validations/user';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';
import { formatDate, formatDateTime } from '@/utils/format';
import { toBranchOptions, useBranchOptions, useRoleOptions } from './shared';

/**
 * Staff accounts for the organization.
 *
 * Backend authority (verified in `com.medicalerp.user` + `com.medicalerp.role`):
 * - `GET    /api/v1/users?search&branchId&role&page&size` -> PageResponse<UserDto>
 * - `POST   /api/v1/users` { email, password, fullName, phone, designation,
 *                            homeBranchId, roleCodes[], branchIds[] }
 * - `PUT    /api/v1/users/{id}` { fullName, phone, designation, homeBranchId }
 * - `PATCH  /api/v1/users/{id}/status` { enabled }
 * - `PUT    /api/v1/users/{id}/roles`    { roleCodes[] }
 * - `PUT    /api/v1/users/{id}/branches` { branchIds[] }
 * - `GET    /api/v1/roles` -> RoleDto[] (id, code, name, ...)
 *
 * The frontend `usersApi.create/update/setEnabled` payloads
 * (`temporaryPassword`/`roleIds`, `/enabled`) do not match those contracts,
 * so mutations below call `http` directly with the verified shapes.
 *
 * Passwords: a password is collected only on create, sent once, and never
 * rendered back. `UserDto` exposes no hash. The backend always creates
 * accounts with `mustChangePassword=true`; the UI therefore shows that as a
 * server-enforced first-login requirement (badge in the list, note on
 * create) instead of sending a client-supplied flag the API would ignore.
 */

const userFormSchema = userSchema
  .extend({
    password: z
      .string()
      .trim()
      .max(72, 'Password must be at most 72 characters'),
    homeBranchId: optionalIdSchema,
    /** Internal only: drives the conditional password rule below. */
    mode: z.enum(['create', 'edit']),
  })
  .superRefine((values, ctx) => {
    if (values.mode === 'create' && values.password.length < 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password'],
        message: 'Password must be at least 8 characters',
      });
    }
  });

type UserFormValues = z.infer<typeof userFormSchema>;

const EMPTY_FORM: UserFormValues = {
  fullName: '',
  email: '',
  phone: '',
  designation: '',
  roleCodes: [],
  branchIds: [],
  password: '',
  homeBranchId: undefined,
  mode: 'create',
};

interface CreateUserPayload {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  designation: string;
  homeBranchId?: number;
  roleCodes: string[];
  branchIds: number[];
}

interface UpdateUserPayload {
  fullName: string;
  phone?: string;
  designation: string;
  homeBranchId?: number;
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

export default function UserManagement() {
  const [searchParams] = useSearchParams();
  const { user: currentUser, hasPermission, hasRole } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();

  const canRead = hasPermission('USER_READ');
  const canWrite = hasPermission('USER_WRITE');
  const isSuperAdmin = hasRole('SUPER_ADMIN');

  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState(
    () => searchParams.get('branchId') ?? 'all',
  );
  const [roleFilter, setRoleFilter] = useState('all');
  const debouncedSearch = useDebounce(search, 300);

  const branchOptionsQuery = useBranchOptions(canRead);
  const branches = useMemo(
    () => branchOptionsQuery.data?.content ?? [],
    [branchOptionsQuery.data],
  );
  const branchNameById = useMemo(() => {
    const map = new Map<number, string>();
    branches.forEach((branch) => map.set(branch.id, branch.name));
    return map;
  }, [branches]);

  const roleOptionsQuery = useRoleOptions(canRead);
  const allRoles = useMemo(() => roleOptionsQuery.data ?? [], [roleOptionsQuery.data]);
  /* Only a super administrator may assign SUPER_ADMIN (enforced server-side
     too); hide it from pickers for everyone else. */
  const assignableRoles = useMemo(
    () => (isSuperAdmin ? allRoles : allRoles.filter((role) => role.code !== 'SUPER_ADMIN')),
    [allRoles, isSuperAdmin],
  );

  /* Server-paged: page state is local and clamped against the latest
     `totalPages` from the response (handlePageChange below). The local-slice
     `usePagination` pattern used for departments would clamp against a
     stale total here. */
  const [page, setPageState] = useState(0);
  const [size, setSizeState] = useState(20);

  const listQuery = useQuery({
    queryKey: ['super-admin', 'users', 'list', debouncedSearch, branchFilter, roleFilter, page, size],
    queryFn: () =>
      usersApi.list({
        page,
        size,
        search: debouncedSearch || undefined,
        branchId: branchFilter === 'all' ? undefined : Number(branchFilter),
        role: roleFilter === 'all' ? undefined : roleFilter,
      }),
    enabled: canRead,
  });

  useEffect(() => {
    setPageState(0);
  }, [debouncedSearch, branchFilter, roleFilter]);

  function handlePageChange(next: number) {
    const lastPage = Math.max(0, (listQuery.data?.totalPages ?? 1) - 1);
    setPageState(Math.min(Math.max(0, Math.trunc(next)), lastPage));
  }

  function handleSizeChange(next: number) {
    setSizeState(Math.max(1, Math.trunc(next) || 1));
    setPageState(0);
  }

  /* ---------------------------- profile form ---------------------------- */

  const [profileOpen, setProfileOpen] = useState(false);
  const [editing, setEditing] = useState<UserDto | null>(null);
  const [mustChangeOnFirstLogin] = useState(true);

  const form = useForm<UserFormValues>({
    resolver: zodResolver(userFormSchema),
    defaultValues: EMPTY_FORM,
  });
  const watchedRoleCodes = form.watch('roleCodes');
  const watchedBranchIds = form.watch('branchIds');

  function toggleRole(code: string, checked: boolean) {
    const current = form.getValues('roleCodes');
    form.setValue(
      'roleCodes',
      checked ? [...new Set([...current, code])] : current.filter((value) => value !== code),
      { shouldDirty: true, shouldTouch: true, shouldValidate: true },
    );
  }

  function toggleBranch(id: number, checked: boolean) {
    const current = form.getValues('branchIds');
    form.setValue(
      'branchIds',
      checked ? [...new Set([...current, id])] : current.filter((value) => value !== id),
      { shouldDirty: true, shouldTouch: true, shouldValidate: true },
    );
  }

  function invalidateUsers() {
    void queryClient.invalidateQueries({ queryKey: ['super-admin', 'users'] });
  }

  function applyProfileFieldErrors(error: unknown) {
    Object.entries(extractFieldErrors(error)).forEach(([field, message]) => {
      form.setError(field as Parameters<typeof form.setError>[0], { message });
    });
  }

  const createMutation = useMutation({
    mutationFn: (body: CreateUserPayload) => http.post<UserDto>(`${API_V1}/users`, body),
    onSuccess: (created) => {
      invalidateUsers();
      push({
        type: 'success',
        message: created.mustChangePassword
          ? `${created.fullName} was created and must change password at first sign-in.`
          : `${created.fullName} was created.`,
      });
      setProfileOpen(false);
      setEditing(null);
      form.reset(EMPTY_FORM);
    },
    onError: (error) => {
      applyProfileFieldErrors(error);
      push({ type: 'error', message: extractErrorMessage(error) });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (variables: { id: number; body: UpdateUserPayload }) =>
      http.put<UserDto>(`${API_V1}/users/${variables.id}`, variables.body),
    onSuccess: (updated) => {
      invalidateUsers();
      push({ type: 'success', message: `${updated.fullName} was updated.` });
      setProfileOpen(false);
      setEditing(null);
      form.reset(EMPTY_FORM);
    },
    onError: (error) => {
      applyProfileFieldErrors(error);
      push({ type: 'error', message: extractErrorMessage(error) });
    },
  });

  function openCreate() {
    setEditing(null);
    form.reset({
      ...EMPTY_FORM,
      branchIds: branchFilter !== 'all' && Number(branchFilter) > 0 ? [Number(branchFilter)] : [],
    });
    setProfileOpen(true);
  }

  function openEdit(user: UserDto) {
    setEditing(user);
    form.reset({
      fullName: user.fullName,
      email: user.email,
      phone: user.phone ?? '',
      designation: user.designation ?? '',
      roleCodes: [...user.roles],
      branchIds: [...user.branchIds],
      password: '',
      homeBranchId: user.homeBranchId ?? undefined,
      mode: 'edit',
    });
    setProfileOpen(true);
  }

  function closeProfile() {
    setProfileOpen(false);
    setEditing(null);
    form.reset(EMPTY_FORM);
  }

  function submitProfile(values: UserFormValues) {
    const phone = values.phone?.trim() ? values.phone.trim() : undefined;
    if (editing) {
      updateMutation.mutate({
        id: editing.id,
        body: {
          fullName: values.fullName.trim(),
          phone,
          designation: values.designation.trim(),
          homeBranchId: values.homeBranchId,
        },
      });
      return;
    }
    createMutation.mutate({
      email: values.email.trim().toLowerCase(),
      password: values.password,
      fullName: values.fullName.trim(),
      phone,
      designation: values.designation.trim(),
      homeBranchId: values.homeBranchId,
      roleCodes: values.roleCodes,
      branchIds: values.branchIds,
    });
  }

  /* ------------------------- roles / branches ------------------------- */

  const [rolesTarget, setRolesTarget] = useState<UserDto | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [branchesTarget, setBranchesTarget] = useState<UserDto | null>(null);
  const [selectedBranches, setSelectedBranches] = useState<number[]>([]);
  const [statusTarget, setStatusTarget] = useState<UserDto | null>(null);

  const assignRolesMutation = useMutation({
    mutationFn: (variables: { id: number; roleCodes: string[] }) =>
      http.put<UserDto>(`${API_V1}/users/${variables.id}/roles`, {
        roleCodes: variables.roleCodes,
      }),
    onSuccess: (updated) => {
      invalidateUsers();
      push({ type: 'success', message: `Roles updated for ${updated.fullName}.` });
      setRolesTarget(null);
      setSelectedRoles([]);
    },
    onError: (error) => {
      push({ type: 'error', message: extractErrorMessage(error) });
    },
  });

  const assignBranchesMutation = useMutation({
    mutationFn: (variables: { id: number; branchIds: number[] }) =>
      http.put<UserDto>(`${API_V1}/users/${variables.id}/branches`, {
        branchIds: variables.branchIds,
      }),
    onSuccess: (updated) => {
      invalidateUsers();
      push({ type: 'success', message: `Branch assignments updated for ${updated.fullName}.` });
      setBranchesTarget(null);
      setSelectedBranches([]);
    },
    onError: (error) => {
      push({ type: 'error', message: extractErrorMessage(error) });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (variables: { id: number; enabled: boolean }) =>
      http.patch<UserDto>(`${API_V1}/users/${variables.id}/status`, {
        enabled: variables.enabled,
      }),
    onSuccess: (updated) => {
      invalidateUsers();
      push({
        type: 'success',
        message: `${updated.fullName} is now ${updated.enabled ? 'enabled' : 'disabled'}.`,
      });
      setStatusTarget(null);
    },
    onError: (error) => {
      push({ type: 'error', message: extractErrorMessage(error) });
      setStatusTarget(null);
    },
  });

  function openAssignRoles(user: UserDto) {
    setRolesTarget(user);
    setSelectedRoles([...user.roles]);
  }

  function openAssignBranches(user: UserDto) {
    setBranchesTarget(user);
    setSelectedBranches([...user.branchIds]);
  }

  function isRestricted(user: UserDto): boolean {
    return !isSuperAdmin && user.roles.includes('SUPER_ADMIN');
  }

  /* ------------------------------- table ------------------------------- */

  const columns: DataTableColumn<UserDto>[] = [
    {
      key: 'fullName',
      header: 'User',
      render: (user) => (
        <div className="min-w-0">
          <p className="font-medium text-slate-900">{user.fullName}</p>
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
      key: 'branches',
      header: 'Branches',
      render: (user) => (
        <div className="flex flex-wrap items-center gap-1 text-xs text-slate-600">
          {user.branchIds.length === 0 ? (
            <span className="text-slate-400">Unassigned</span>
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
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">
              <KeyRound className="h-3 w-3" aria-hidden="true" />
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
    {
      key: 'createdAt',
      header: 'Created',
      render: (user) => (
        <span className="text-sm text-slate-600">{formatDate(user.createdAt)}</span>
      ),
    },
  ];

  const branchFilterOptions = useMemo(
    () => [{ value: 'all', label: 'All branches' }, ...toBranchOptions(branches)],
    [branches],
  );

  const roleFilterOptions = useMemo(
    () => [
      { value: 'all', label: 'All roles' },
      ...allRoles.map((role) => ({
        value: role.code,
        label: `${role.name} (${role.code})`,
      })),
    ],
    [allRoles],
  );

  const homeBranchOptions = useMemo(
    () => [
      { value: '', label: 'No home branch — assignments only' },
      ...toBranchOptions(branches),
    ],
    [branches],
  );

  const profileSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & access"
        description="Staff accounts, roles, branch assignments and sign-in access for this organization."
        breadcrumb={[
          { label: 'Administration', to: '/admin' },
          { label: 'Users & access' },
        ]}
        actions={
          <ProtectedAction permission="USER_WRITE">
            <button type="button" className="btn-primary" onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New user
            </button>
          </ProtectedAction>
        }
      />

      <FilterPanel
        onReset={() => {
          setSearch('');
          setBranchFilter('all');
          setRoleFilter('all');
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search name, email or designation…"
            className="self-end"
          />
          <FormSelect
            label="Branch"
            options={branchFilterOptions}
            value={branchFilter}
            onChange={(event) => setBranchFilter(event.target.value)}
            disabled={branches.length === 0}
          />
          <FormSelect
            label="Role"
            options={roleFilterOptions}
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
            disabled={allRoles.length === 0}
          />
        </div>
      </FilterPanel>

      {!canRead ? (
        <div className="card">
          <EmptyState
            title="User access required"
            description="Your account does not carry the USER_READ permission."
          />
        </div>
      ) : (
        <div className="space-y-3">
          <DataTable<UserDto>
            columns={columns}
            data={listQuery.data?.content ?? []}
            rowKey={(user) => user.id}
            loading={listQuery.isLoading}
            error={listQuery.isError ? extractErrorMessage(listQuery.error) : null}
            onRetry={() => listQuery.refetch()}
            emptyMessage="No users found"
            emptyDescription="Adjust the filters, or create the first staff account."
            actions={
              canWrite
                ? (user) =>
                    isRestricted(user) ? (
                      <span className="text-xs text-slate-400">Super admin only</span>
                    ) : (
                      <ProtectedAction permission="USER_WRITE">
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => openEdit(user)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => openAssignRoles(user)}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            Roles
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => openAssignBranches(user)}
                          >
                            Branches
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={user.enabled && currentUser?.id === user.id}
                            title={
                              user.enabled && currentUser?.id === user.id
                                ? 'You cannot disable your own account'
                                : undefined
                            }
                            onClick={() => setStatusTarget(user)}
                          >
                            <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            {user.enabled ? 'Disable' : 'Enable'}
                          </button>
                        </div>
                      </ProtectedAction>
                    )
                : undefined
            }
          />
          <Pagination
            page={page}
            size={size}
            totalElements={listQuery.data?.totalElements ?? 0}
            totalPages={listQuery.data?.totalPages ?? 1}
            onPageChange={handlePageChange}
            onSizeChange={handleSizeChange}
          />
        </div>
      )}

      {/* ------------------------- create / edit profile ------------------------- */}
      <Modal
        open={profileOpen}
        onClose={closeProfile}
        title={editing ? `Edit ${editing.fullName}` : 'New user'}
        description={
          editing
            ? 'Profile fields only. Roles and branch assignments are managed from the row actions.'
            : 'Creates an enabled account. The user must change the password at first sign-in.'
        }
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={closeProfile}>
              Cancel
            </button>
            <button
              type="submit"
              form="user-form"
              className="btn-primary"
              disabled={profileSaving}
            >
              {profileSaving ? 'Saving…' : editing ? 'Save changes' : 'Create user'}
            </button>
          </>
        }
      >
        <form
          id="user-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={form.handleSubmit(submitProfile)}
          noValidate
        >
          <FormInput
            label="Full name"
            required
            autoComplete="name"
            error={form.formState.errors.fullName?.message}
            {...form.register('fullName')}
          />
          <FormInput
            label="Email"
            required
            type="email"
            autoComplete="email"
            disabled={Boolean(editing)}
            hint={editing ? 'Email addresses cannot be changed' : 'Used as the sign-in identifier'}
            error={form.formState.errors.email?.message}
            {...form.register('email')}
          />
          <FormInput
            label="Designation"
            required
            placeholder="e.g. Staff Nurse"
            error={form.formState.errors.designation?.message}
            {...form.register('designation')}
          />
          <FormInput
            label="Phone"
            type="tel"
            autoComplete="tel"
            error={form.formState.errors.phone?.message}
            {...form.register('phone')}
          />

          {!editing ? (
            <>
              <FormInput
                label="Password"
                required
                type="password"
                autoComplete="new-password"
                hint="8–72 characters. Shown once here and never stored in the browser."
                error={form.formState.errors.password?.message}
                {...form.register('password')}
              />
              <div className="flex items-end pb-1">
                <label className="flex cursor-not-allowed items-start gap-2 text-sm text-slate-600">
                  <input
                    type="checkbox"
                    checked={mustChangeOnFirstLogin}
                    disabled
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>
                    Must change password at first sign-in
                    <span className="block text-xs text-slate-500">
                      Enforced by the server for every new account.
                    </span>
                  </span>
                </label>
              </div>
            </>
          ) : editing.mustChangePassword ? (
            <div className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
              This account still has to change its password at first sign-in.
            </div>
          ) : null}

          <FormSelect
            label="Home branch"
            options={homeBranchOptions}
            hint="Assignments below decide where the user can work; home is the default landing branch."
            error={form.formState.errors.homeBranchId?.message}
            {...form.register('homeBranchId')}
          />

          {!editing ? (
            <>
              <fieldset className="sm:col-span-2">
                <legend className="form-label">
                  Roles
                  <span className="ml-0.5 text-red-600" aria-hidden="true">
                    *
                  </span>
                </legend>
                {roleOptionsQuery.isLoading ? (
                  <p className="text-sm text-slate-500">Loading roles…</p>
                ) : assignableRoles.length === 0 ? (
                  <p className="text-sm text-slate-500">No roles available.</p>
                ) : (
                  <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                    {assignableRoles.map((role) => (
                      <label
                        key={role.id}
                        className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={watchedRoleCodes.includes(role.code)}
                          onChange={(event) => toggleRole(role.code, event.target.checked)}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600"
                        />
                        <span className="min-w-0">
                          <span className="font-medium text-slate-900">{role.name}</span>{' '}
                          <span className="font-mono text-xs text-slate-500">({role.code})</span>
                          {role.description ? (
                            <span className="block truncate text-xs text-slate-500">
                              {role.description}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                {form.formState.errors.roleCodes?.message ? (
                  <p role="alert" className="mt-1.5 text-xs text-red-600">
                    {form.formState.errors.roleCodes.message}
                  </p>
                ) : null}
              </fieldset>

              <fieldset className="sm:col-span-2">
                <legend className="form-label">
                  Branch assignments
                  <span className="ml-0.5 text-red-600" aria-hidden="true">
                    *
                  </span>
                </legend>
                {branchOptionsQuery.isLoading ? (
                  <p className="text-sm text-slate-500">Loading branches…</p>
                ) : branches.length === 0 ? (
                  <p className="text-sm text-slate-500">No branches available.</p>
                ) : (
                  <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                    {branches.map((branch) => (
                      <label
                        key={branch.id}
                        className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={watchedBranchIds.includes(branch.id)}
                          onChange={(event) => toggleBranch(branch.id, event.target.checked)}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600"
                        />
                        <span className="min-w-0">
                          <span className="font-medium text-slate-900">{branch.name}</span>{' '}
                          <span className="font-mono text-xs text-slate-500">({branch.code})</span>
                          {!branch.active ? (
                            <span className="ml-1 text-xs text-slate-400">Inactive</span>
                          ) : null}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                {form.formState.errors.branchIds?.message ? (
                  <p role="alert" className="mt-1.5 text-xs text-red-600">
                    {form.formState.errors.branchIds.message}
                  </p>
                ) : null}
              </fieldset>
            </>
          ) : null}
        </form>
      </Modal>

      {/* ------------------------------- assign roles ------------------------------- */}
      <Modal
        open={Boolean(rolesTarget)}
        onClose={() => setRolesTarget(null)}
        title={rolesTarget ? `Roles for ${rolesTarget.fullName}` : 'Assign roles'}
        description="Replaces the current role set. At least one role is required."
        size="lg"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setRolesTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={selectedRoles.length === 0 || assignRolesMutation.isPending}
              onClick={() => {
                if (rolesTarget) {
                  assignRolesMutation.mutate({ id: rolesTarget.id, roleCodes: selectedRoles });
                }
              }}
            >
              {assignRolesMutation.isPending ? 'Saving…' : 'Save roles'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {roleOptionsQuery.isError ? (
            <p className="text-sm text-red-600">
              {extractErrorMessage(roleOptionsQuery.error)}
            </p>
          ) : assignableRoles.length === 0 ? (
            <p className="text-sm text-slate-500">No roles available.</p>
          ) : (
            <div className="max-h-80 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
              {assignableRoles.map((role) => (
                <label
                  key={role.id}
                  className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={selectedRoles.includes(role.code)}
                    onChange={(event) =>
                      setSelectedRoles((current) =>
                        event.target.checked
                          ? [...new Set([...current, role.code])]
                          : current.filter((code) => code !== role.code),
                      )
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600"
                  />
                  <span className="min-w-0">
                    <span className="font-medium text-slate-900">{role.name}</span>{' '}
                    <span className="font-mono text-xs text-slate-500">({role.code})</span>
                    {role.description ? (
                      <span className="block text-xs text-slate-500">{role.description}</span>
                    ) : null}
                  </span>
                </label>
              ))}
            </div>
          )}
          {selectedRoles.length === 0 ? (
            <p className="text-xs text-slate-500">Select at least one role to save.</p>
          ) : null}
        </div>
      </Modal>

      {/* ----------------------------- assign branches ----------------------------- */}
      <Modal
        open={Boolean(branchesTarget)}
        onClose={() => setBranchesTarget(null)}
        title={branchesTarget ? `Branches for ${branchesTarget.fullName}` : 'Assign branches'}
        description="Replaces active assignments. At least one branch is required; the home branch is unchanged here."
        size="lg"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setBranchesTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={selectedBranches.length === 0 || assignBranchesMutation.isPending}
              onClick={() => {
                if (branchesTarget) {
                  assignBranchesMutation.mutate({
                    id: branchesTarget.id,
                    branchIds: selectedBranches,
                  });
                }
              }}
            >
              {assignBranchesMutation.isPending ? 'Saving…' : 'Save branches'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {branchOptionsQuery.isError ? (
            <p className="text-sm text-red-600">
              {extractErrorMessage(branchOptionsQuery.error)}
            </p>
          ) : branches.length === 0 ? (
            <p className="text-sm text-slate-500">No branches available.</p>
          ) : (
            <div className="max-h-80 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
              {branches.map((branch) => (
                <label
                  key={branch.id}
                  className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={selectedBranches.includes(branch.id)}
                    onChange={(event) =>
                      setSelectedBranches((current) =>
                        event.target.checked
                          ? [...new Set([...current, branch.id])]
                          : current.filter((id) => id !== branch.id),
                      )
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600"
                  />
                  <span className="min-w-0">
                    <span className="font-medium text-slate-900">{branch.name}</span>{' '}
                    <span className="font-mono text-xs text-slate-500">({branch.code})</span>
                    {!branch.active ? (
                      <span className="ml-1 text-xs text-slate-400">Inactive</span>
                    ) : null}
                    {branchesTarget?.homeBranchId === branch.id ? (
                      <span className="ml-1 text-xs font-medium text-blue-700">Home</span>
                    ) : null}
                  </span>
                </label>
              ))}
            </div>
          )}
          {selectedBranches.length === 0 ? (
            <p className="text-xs text-slate-500">Select at least one branch to save.</p>
          ) : null}
        </div>
      </Modal>

      {/* ------------------------------- enable/disable ------------------------------- */}
      <ConfirmationDialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={() => {
          if (statusTarget) {
            statusMutation.mutate({ id: statusTarget.id, enabled: !statusTarget.enabled });
          }
        }}
        title={statusTarget?.enabled ? 'Disable user' : 'Enable user'}
        message={
          statusTarget
            ? statusTarget.enabled
              ? `Disable ${statusTarget.fullName} (${statusTarget.email})? Sign-in stops immediately and active sessions are revoked.`
              : `Enable ${statusTarget.fullName} (${statusTarget.email})? They can sign in again with their existing credentials.`
            : ''
        }
        confirmLabel={statusTarget?.enabled ? 'Disable' : 'Enable'}
        destructive={Boolean(statusTarget?.enabled)}
        loading={statusMutation.isPending}
      />
    </div>
  );
}
