import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Pencil, Plus, Power } from 'lucide-react';
import { API_V1, http } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { usePagination } from '@/hooks/usePagination';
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
import type { DepartmentDto } from '@/types/domain';
import { departmentSchema, type DepartmentFormValues } from '@/validations/department';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';
import { formatDate } from '@/utils/format';
import {
  departmentKindLabel,
  toBranchOptions,
  toDepartmentKindOptions,
  useBranchOptions,
} from './shared';

/**
 * Departments for one branch at a time.
 *
 * Backend authority (verified in `com.medicalerp.department`):
 * - `GET    /api/v1/branches/{branchId}/departments`     -> DepartmentDto[]
 * - `POST   /api/v1/branches/{branchId}/departments` { name, code, kind }
 * - `PUT    /api/v1/departments/{id}`            { name, kind }   (code and branch are immutable)
 * - `PATCH  /api/v1/departments/{id}/status`     { active }
 *
 * There is no `GET/POST /departments` collection and no delete endpoint in
 * the backend, so `departmentsApi` (which targets those paths) is
 * deliberately not used here; calls go through `http` against the verified
 * paths above. The branch picker is a plain select fed by the branches
 * service (`useBranchOptions`) rather than `BranchSelector`, because that
 * component drives the global session branch in `AuthContext`.
 *
 * A `?branchId=` query parameter (used by BranchDetails) seeds the picker.
 */

const EMPTY_FORM: DepartmentFormValues = {
  branchId: 0,
  name: '',
  code: '',
  kind: 'CLINICAL',
};

export default function DepartmentManagement() {
  const [searchParams] = useSearchParams();
  const { hasPermission, currentBranchId } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();

  const canRead = hasPermission('DEPARTMENT_READ');
  const canWrite = hasPermission('DEPARTMENT_WRITE');

  const branchOptionsQuery = useBranchOptions(canRead);
  const branchOptions = useMemo(
    () => branchOptionsQuery.data?.content ?? [],
    [branchOptionsQuery.data],
  );
  const branchSelectOptions = useMemo(
    () =>
      branchOptions.length > 0
        ? toBranchOptions(branchOptions)
        : [{ value: '', label: 'No branches available' }],
    [branchOptions],
  );

  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    () => searchParams.get('branchId') ?? (currentBranchId ? String(currentBranchId) : ''),
  );

  /* Seed the picker once branches load: honour ?branchId=, then the
     session branch, then the first branch in the organization. */
  useEffect(() => {
    if (branchOptions.length === 0) return;
    setSelectedBranchId((current) => {
      if (current && branchOptions.some((branch) => String(branch.id) === current)) {
        return current;
      }
      const wanted = searchParams.get('branchId') ?? (currentBranchId ? String(currentBranchId) : '');
      if (wanted && branchOptions.some((branch) => String(branch.id) === wanted)) {
        return wanted;
      }
      return String(branchOptions[0].id);
    });
    // User changes after the first valid seed must stick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchOptions]);

  const selectedBranchIdNumber = Number.parseInt(selectedBranchId, 10);
  const hasSelectedBranch =
    Number.isSafeInteger(selectedBranchIdNumber) && selectedBranchIdNumber > 0;
  const selectedBranch = branchOptions.find((branch) => branch.id === selectedBranchIdNumber);

  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const debouncedSearch = useDebounce(search, 300);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<DepartmentDto | null>(null);
  const [statusTarget, setStatusTarget] = useState<DepartmentDto | null>(null);

  const form = useForm<DepartmentFormValues>({
    resolver: zodResolver(departmentSchema),
    defaultValues: EMPTY_FORM,
  });

  const listQuery = useQuery({
    queryKey: ['super-admin', 'departments', selectedBranchId],
    queryFn: () =>
      http.get<DepartmentDto[]>(`${API_V1}/branches/${selectedBranchIdNumber}/departments`),
    enabled: canRead && hasSelectedBranch,
  });

  const loaded = useMemo(() => listQuery.data ?? [], [listQuery.data]);

  const kindOptions = useMemo(() => {
    const fromLoaded = loaded
      .map((department) => department.kind)
      .filter((kind): kind is string => Boolean(kind && kind.trim()));
    const seen = new Set<string>();
    const options: Array<{ value: string; label: string }> = [
      { value: 'all', label: 'All kinds' },
    ];
    [...toDepartmentKindOptions().map((option) => String(option.value)), ...fromLoaded].forEach(
      (kind) => {
        if (seen.has(kind)) return;
        seen.add(kind);
        options.push({ value: kind, label: departmentKindLabel(kind) });
      },
    );
    return options;
  }, [loaded]);

  const formKindOptions = useMemo(() => {
    const options = toDepartmentKindOptions().map((option) => ({
      value: String(option.value),
      label: option.label,
    }));
    if (editing?.kind && !options.some((option) => option.value === editing.kind)) {
      options.push({ value: editing.kind, label: departmentKindLabel(editing.kind) });
    }
    return options;
  }, [editing]);

  const filtered = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase();
    return loaded.filter((department) => {
      if (kindFilter !== 'all' && department.kind !== kindFilter) return false;
      if (statusFilter === 'active' && !department.active) return false;
      if (statusFilter === 'inactive' && department.active) return false;
      if (!term) return true;
      return [department.name, department.code, department.kind, department.branchName ?? '']
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  }, [debouncedSearch, kindFilter, loaded, statusFilter]);

  const pagination = usePagination({
    initialSize: 20,
    totalElements: filtered.length,
  });
  const { page, size, setPage, setSize } = pagination;
  const pageRows = filtered.slice(page * size, page * size + size);

  useEffect(() => {
    setPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, kindFilter, statusFilter, selectedBranchId]);

  function invalidateDepartments() {
    void queryClient.invalidateQueries({ queryKey: ['super-admin', 'departments'] });
  }

  function applyFieldErrors(error: unknown) {
    Object.entries(extractFieldErrors(error)).forEach(([field, message]) => {
      if (field === 'name' || field === 'code' || field === 'kind' || field === 'branchId') {
        form.setError(field, { message });
      }
    });
  }

  const createMutation = useMutation({
    mutationFn: (variables: { branchId: number; name: string; code: string; kind: string }) =>
      http.post<DepartmentDto>(`${API_V1}/branches/${variables.branchId}/departments`, {
        name: variables.name,
        code: variables.code,
        kind: variables.kind,
      }),
    onSuccess: (department) => {
      invalidateDepartments();
      push({ type: 'success', message: `${department.name} was created.` });
      setOpen(false);
      setEditing(null);
    },
    onError: (error) => {
      applyFieldErrors(error);
      push({ type: 'error', message: extractErrorMessage(error) });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (variables: { id: number; name: string; kind: string }) =>
      http.put<DepartmentDto>(`${API_V1}/departments/${variables.id}`, {
        name: variables.name,
        kind: variables.kind,
      }),
    onSuccess: (department) => {
      invalidateDepartments();
      push({ type: 'success', message: `${department.name} was updated.` });
      setOpen(false);
      setEditing(null);
    },
    onError: (error) => {
      applyFieldErrors(error);
      push({ type: 'error', message: extractErrorMessage(error) });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (variables: { id: number; active: boolean }) =>
      http.patch<DepartmentDto>(`${API_V1}/departments/${variables.id}/status`, {
        active: variables.active,
      }),
    onSuccess: (department) => {
      invalidateDepartments();
      push({
        type: 'success',
        message: `${department.name} is now ${department.active ? 'active' : 'inactive'}.`,
      });
      setStatusTarget(null);
    },
    onError: (error) => {
      push({ type: 'error', message: extractErrorMessage(error) });
      setStatusTarget(null);
    },
  });

  function openCreate() {
    setEditing(null);
    form.reset({
      ...EMPTY_FORM,
      branchId: hasSelectedBranch ? selectedBranchIdNumber : 0,
    });
    setOpen(true);
  }

  function openEdit(department: DepartmentDto) {
    setEditing(department);
    form.reset({
      branchId: department.branchId,
      name: department.name,
      code: department.code,
      kind: department.kind || 'CLINICAL',
    });
    setOpen(true);
  }

  function closeModal() {
    setOpen(false);
    setEditing(null);
  }

  function submit(values: DepartmentFormValues) {
    if (editing) {
      updateMutation.mutate({
        id: editing.id,
        name: values.name.trim(),
        kind: values.kind.trim().toUpperCase(),
      });
      return;
    }
    createMutation.mutate({
      branchId: values.branchId,
      name: values.name.trim(),
      code: values.code.trim().toUpperCase(),
      kind: values.kind.trim().toUpperCase(),
    });
  }

  const activeCount = loaded.filter((department) => department.active).length;
  const kindCount = new Set(loaded.map((department) => department.kind)).size;

  const columns: DataTableColumn<DepartmentDto>[] = [
    {
      key: 'name',
      header: 'Department',
      render: (department) => (
        <div className="min-w-0">
          <p className="font-medium text-slate-900">{department.name}</p>
          {department.branchName ? (
            <p className="mt-0.5 truncate text-xs text-slate-500">{department.branchName}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'code',
      header: 'Code',
      render: (department) => (
        <span className="font-mono text-xs text-slate-600">{department.code}</span>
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Departments"
        description={
          selectedBranch
            ? `Units operating at ${selectedBranch.name} (${selectedBranch.code}).`
            : 'Clinical, pharmacy, laboratory and administrative units, per branch.'
        }
        breadcrumb={[
          { label: 'Administration', to: '/admin' },
          { label: 'Departments' },
        ]}
        actions={
          <ProtectedAction permission="DEPARTMENT_WRITE">
            <button
              type="button"
              className="btn-primary"
              onClick={openCreate}
              disabled={!hasSelectedBranch}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New department
            </button>
          </ProtectedAction>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Total</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {listQuery.isLoading ? '—' : loaded.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {selectedBranch ? `at ${selectedBranch.code}` : 'in the selected branch'}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Active</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {listQuery.isLoading ? '—' : activeCount}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {loaded.length - activeCount} inactive
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Kinds</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {listQuery.isLoading ? '—' : kindCount}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">distinct department kinds</p>
        </div>
      </div>

      <FilterPanel
        onReset={() => {
          setSearch('');
          setKindFilter('all');
          setStatusFilter('all');
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormSelect
            label="Branch"
            options={branchSelectOptions}
            value={selectedBranchId}
            onChange={(event) => setSelectedBranchId(event.target.value)}
            disabled={branchOptionsQuery.isLoading || branchOptions.length === 0}
            hint={
              branchOptionsQuery.isError
                ? extractErrorMessage(branchOptionsQuery.error)
                : undefined
            }
          />
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search name or code…"
            className="self-end"
          />
          <FormSelect
            label="Kind"
            options={kindOptions}
            value={kindFilter}
            onChange={(event) => setKindFilter(event.target.value)}
          />
          <FormSelect
            label="Status"
            options={[
              { value: 'all', label: 'All statuses' },
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Inactive' },
            ]}
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          />
        </div>
      </FilterPanel>

      {!canRead ? (
        <div className="card">
          <EmptyState
            title="Department access required"
            description="Your account does not carry the DEPARTMENT_READ permission."
          />
        </div>
      ) : branchOptionsQuery.isLoading ? (
        <div className="card p-5">
          <EmptyState title="Loading branches" description="Preparing the branch picker…" />
        </div>
      ) : branchOptions.length === 0 ? (
        <div className="card">
          <EmptyState
            title="No branches yet"
            description="Departments belong to a branch. Create the first branch, then add its departments."
            action={
              <Link to="/admin/branches" className="btn-primary btn-sm">
                Open branches
              </Link>
            }
          />
        </div>
      ) : (
        <div className="space-y-3">
          <DataTable<DepartmentDto>
            columns={columns}
            data={pageRows}
            rowKey={(department) => department.id}
            loading={listQuery.isLoading}
            error={listQuery.isError ? extractErrorMessage(listQuery.error) : null}
            onRetry={() => listQuery.refetch()}
            emptyMessage="No departments found"
            emptyDescription={
              hasSelectedBranch
                ? 'Adjust the filters, or create the first department for this branch.'
                : 'Select a branch to list its departments.'
            }
            actions={
              canWrite
                ? (department) => (
                    <ProtectedAction permission="DEPARTMENT_WRITE">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => openEdit(department)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => setStatusTarget(department)}
                        >
                          <Power className="h-3.5 w-3.5" aria-hidden="true" />
                          {department.active ? 'Deactivate' : 'Activate'}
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
            totalElements={filtered.length}
            totalPages={Math.max(1, Math.ceil(filtered.length / size))}
            onPageChange={setPage}
            onSizeChange={setSize}
          />
        </div>
      )}

      <Modal
        open={open}
        onClose={closeModal}
        title={editing ? `Edit ${editing.name}` : 'New department'}
        description={
          editing
            ? 'Codes and branch ownership are permanent; name and kind can be updated.'
            : 'The department is created active in the selected branch. The code must be unique inside that branch.'
        }
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={closeModal}>
              Cancel
            </button>
            <button
              type="submit"
              form="department-form"
              className="btn-primary"
              disabled={createMutation.isPending || updateMutation.isPending}
            >
              {createMutation.isPending || updateMutation.isPending
                ? 'Saving…'
                : editing
                  ? 'Save changes'
                  : 'Create department'}
            </button>
          </>
        }
      >
        <form
          id="department-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={form.handleSubmit(submit)}
          noValidate
        >
          <div className="sm:col-span-2">
            <FormSelect
              label="Branch"
              required
              disabled={Boolean(editing)}
              hint={editing ? 'Departments cannot move between branches' : undefined}
              options={
                editing
                  ? [
                      {
                        value: editing.branchId,
                        label: editing.branchName
                          ? `${editing.branchName}`
                          : `Branch #${editing.branchId}`,
                      },
                    ]
                  : branchSelectOptions
              }
              error={form.formState.errors.branchId?.message}
              {...form.register('branchId', { valueAsNumber: true })}
            />
          </div>
          <FormInput
            label="Name"
            required
            placeholder="e.g. Outpatient Clinic"
            error={form.formState.errors.name?.message}
            {...form.register('name')}
          />
          <FormInput
            label="Code"
            required
            disabled={Boolean(editing)}
            hint={editing ? 'Department codes cannot be changed' : 'e.g. OP-CLINIC'}
            className="uppercase"
            error={form.formState.errors.code?.message}
            {...form.register('code')}
          />
          <div className="sm:col-span-2">
            <FormSelect
              label="Kind"
              required
              options={formKindOptions}
              error={form.formState.errors.kind?.message}
              {...form.register('kind')}
            />
          </div>
        </form>
      </Modal>

      <ConfirmationDialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={() => {
          if (statusTarget) {
            statusMutation.mutate({ id: statusTarget.id, active: !statusTarget.active });
          }
        }}
        title={statusTarget?.active ? 'Deactivate department' : 'Activate department'}
        message={
          statusTarget
            ? statusTarget.active
              ? `Deactivate ${statusTarget.name}? It will disappear from department pickers for ${statusTarget.branchName ?? 'this branch'}.`
              : `Activate ${statusTarget.name}? It returns to department pickers immediately.`
            : ''
        }
        confirmLabel={statusTarget?.active ? 'Deactivate' : 'Activate'}
        destructive={Boolean(statusTarget?.active)}
        loading={statusMutation.isPending}
      />
    </div>
  );
}
