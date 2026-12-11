import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, Pencil, Plus, Power } from 'lucide-react';
import { API_V1, http } from '@/api/client';
import { branchesApi } from '@/services/branches';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { usePagination } from '@/hooks/usePagination';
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
import { SearchBar } from '@/components/SearchBar';
import { StatusBadge } from '@/components/StatusBadge';
import type { BranchDto, BranchRequest } from '@/types/domain';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';
import { formatDate } from '@/utils/format';

/**
 * Branch directory: paginated search, active filter, create/edit and
 * activation toggle. Each row opens `/admin/branches/:id`.
 */

const branchSchema = z.object({
  name: z.string().trim().min(2, 'Enter the branch name').max(200, 'Maximum 200 characters'),
  code: z
    .string()
    .trim()
    .min(1, 'Branch code is required')
    .max(40, 'Maximum 40 characters')
    .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, digits, hyphens or underscores'),
  address: z.string().trim().max(400, 'Maximum 400 characters'),
  city: z.string().trim().max(100, 'Maximum 100 characters'),
  state: z.string().trim().max(100, 'Maximum 100 characters'),
  postalCode: z.string().trim().max(20, 'Maximum 20 characters'),
  contactNumber: z.string().trim().max(40, 'Maximum 40 characters'),
  email: z
    .string()
    .trim()
    .max(160, 'Maximum 160 characters')
    .email('Enter a valid email address')
    .or(z.literal('')),
  timezone: z.string().trim().min(1, 'Timezone is required').max(60, 'Maximum 60 characters'),
});

type BranchFormValues = z.infer<typeof branchSchema>;

const EMPTY_FORM: BranchFormValues = {
  name: '',
  code: '',
  address: '',
  city: '',
  state: '',
  postalCode: '',
  contactNumber: '',
  email: '',
  timezone: 'UTC',
};

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

export default function BranchManagement() {
  const { hasPermission } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const canRead = hasPermission('BRANCH_READ');
  const canWrite = hasPermission('BRANCH_WRITE');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const debouncedSearch = useDebounce(search, 300);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<BranchDto | null>(null);
  const [statusTarget, setStatusTarget] = useState<BranchDto | null>(null);

  const form = useForm<BranchFormValues>({
    resolver: zodResolver(branchSchema),
    defaultValues: EMPTY_FORM,
  });

  const listQuery = useQuery({
    queryKey: ['super-admin', 'branches', debouncedSearch, statusFilter],
    queryFn: () =>
      branchesApi.list({
        page: 0,
        size: 100,
        search: debouncedSearch || undefined,
        active: statusFilter === 'all' ? undefined : statusFilter === 'active',
      }),
    enabled: canRead,
  });

  const pagination = usePagination({
    initialSize: 20,
    totalElements: listQuery.data?.totalElements ?? 0,
  });
  const { page, size, setPage, setSize } = pagination;

  /* The API is paginated; the query above is page-less by design so filters
     never strand the table on an empty page. Slice locally on the loaded set. */
  const loaded = listQuery.data?.content ?? [];
  const pageRows = loaded.slice(page * size, page * size + size);

  useEffect(() => {
    setPage(0);
  }, [debouncedSearch, statusFilter, setPage]);

  const createMutation = useMutation({
    mutationFn: (body: BranchRequest) => branchesApi.create(body),
    onSuccess: (branch) => {
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'branches'] });
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'branch-options'] });
      push({ type: 'success', message: `${branch.name} was created.` });
      setOpen(false);
      setEditing(null);
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      Object.entries(fieldErrors).forEach(([field, message]) => {
        form.setError(field as Parameters<typeof form.setError>[0], { message });
      });
      push({ type: 'error', message: extractErrorMessage(error) });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (variables: { id: number; body: Partial<BranchRequest> }) =>
      branchesApi.update(variables.id, variables.body),
    onSuccess: (branch) => {
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'branches'] });
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'branch-options'] });
      push({ type: 'success', message: `${branch.name} was updated.` });
      setOpen(false);
      setEditing(null);
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      Object.entries(fieldErrors).forEach(([field, message]) => {
        form.setError(field as Parameters<typeof form.setError>[0], { message });
      });
      push({ type: 'error', message: extractErrorMessage(error) });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (variables: { id: number; active: boolean }) =>
      http.patch<BranchDto>(`${API_V1}/branches/${variables.id}/status`, {
        active: variables.active,
      }),
    onSuccess: (branch) => {
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'branches'] });
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'branch-options'] });
      push({
        type: 'success',
        message: `${branch.name} is now ${branch.active ? 'active' : 'inactive'}.`,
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
    form.reset(EMPTY_FORM);
    setOpen(true);
  }

  function openEdit(branch: BranchDto) {
    setEditing(branch);
    form.reset({
      name: branch.name,
      code: branch.code,
      address: branch.address ?? '',
      city: branch.city ?? '',
      state: branch.state ?? '',
      postalCode: branch.postalCode ?? '',
      contactNumber: branch.contactNumber ?? '',
      email: branch.email ?? '',
      timezone: branch.timezone || 'UTC',
    });
    setOpen(true);
  }

  function closeModal() {
    setOpen(false);
    setEditing(null);
  }

  function submit(values: BranchFormValues) {
    const body: BranchRequest = {
      name: values.name,
      code: values.code.toUpperCase(),
      address: values.address || undefined,
      city: values.city || undefined,
      state: values.state || undefined,
      postalCode: values.postalCode || undefined,
      contactNumber: values.contactNumber || undefined,
      email: values.email || undefined,
      timezone: values.timezone,
    };

    if (editing) {
      const { code: _code, ...updateBody } = body;
      updateMutation.mutate({ id: editing.id, body: updateBody });
    } else {
      createMutation.mutate(body);
    }
  }

  const columns: DataTableColumn<BranchDto>[] = [
    {
      key: 'name',
      header: 'Branch',
      render: (branch) => (
        <div className="min-w-0">
          <Link
            to={`/admin/branches/${branch.id}`}
            className="font-medium text-slate-900 hover:text-blue-700"
          >
            {branch.name}
          </Link>
          {branch.organizationName ? (
            <p className="mt-0.5 truncate text-xs text-slate-500">{branch.organizationName}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'code',
      header: 'Code',
      render: (branch) => <span className="font-mono text-xs text-slate-600">{branch.code}</span>,
    },
    {
      key: 'city',
      header: 'City',
      render: (branch) => (
        <div className="text-sm text-slate-600">
          {branch.city ?? '—'}
          {branch.state ? <span className="block text-xs text-slate-500">{branch.state}</span> : null}
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (branch) => (
        <div className="text-xs text-slate-600">
          <p>{branch.contactNumber ?? '—'}</p>
          <p className="text-slate-500">{branch.email ?? '—'}</p>
        </div>
      ),
    },
    {
      key: 'active',
      header: 'Status',
      render: (branch) => (
        <StatusBadge
          status={branch.active ? 'ACTIVE' : 'INACTIVE'}
          label={branch.active ? 'Active' : 'Inactive'}
        />
      ),
    },
    {
      key: 'createdAt',
      header: 'Created',
      render: (branch) => <span className="text-sm text-slate-600">{formatDate(branch.createdAt)}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Branches"
        description="Locations, contact details and activation state for this organization."
        breadcrumb={[{ label: 'Administration', to: '/admin' }, { label: 'Branches' }]}
        actions={
          canWrite ? (
            <button type="button" className="btn-primary" onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New branch
            </button>
          ) : null
        }
      />

      <FilterPanel onReset={() => { setSearch(''); setStatusFilter('all'); }}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-1">
            <SearchBar value={search} onChange={setSearch} placeholder="Search name, code or city…" />
          </div>
          <FormSelect
            label="Status"
            options={STATUS_OPTIONS}
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          />
        </div>
      </FilterPanel>

      {canRead ? (
        <div className="space-y-3">
          <DataTable<BranchDto>
            columns={columns}
            data={pageRows}
            rowKey={(branch) => branch.id}
            loading={listQuery.isLoading}
            error={listQuery.isError ? extractErrorMessage(listQuery.error) : null}
            onRetry={() => listQuery.refetch()}
            emptyMessage="No branches found"
            emptyDescription="Adjust the filters, or create the first branch."
            onRowClick={(branch) => {
              window.location.assign(`/admin/branches/${branch.id}`);
            }}
            actions={(branch) => (
              <div className="flex items-center justify-end gap-1">
                <Link
                  to={`/admin/branches/${branch.id}`}
                  className="btn-ghost btn-sm"
                  onClick={(event) => event.stopPropagation()}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Open
                </Link>
                {canWrite ? (
                  <>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        openEdit(branch);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        setStatusTarget(branch);
                      }}
                    >
                      <Power className="h-3.5 w-3.5" aria-hidden="true" />
                      {branch.active ? 'Deactivate' : 'Activate'}
                    </button>
                  </>
                ) : null}
              </div>
            )}
          />

          <Pagination
            page={page}
            size={size}
            totalElements={loaded.length}
            totalPages={Math.max(1, Math.ceil(loaded.length / size))}
            onPageChange={setPage}
            onSizeChange={setSize}
          />
        </div>
      ) : (
        <div className="card">
          <EmptyState
            title="Branch access required"
            description="Your account does not carry the BRANCH_READ permission."
          />
        </div>
      )}

      <Modal
        open={open}
        onClose={closeModal}
        title={editing ? `Edit ${editing.name}` : 'New branch'}
        description={
          editing
            ? 'Branch codes are permanent; contact and address fields can be updated.'
            : 'Branches are created active. The code must be unique inside the organization.'
        }
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={closeModal}>
              Cancel
            </button>
            <button
              type="submit"
              form="branch-form"
              className="btn-primary"
              disabled={createMutation.isPending || updateMutation.isPending}
            >
              {createMutation.isPending || updateMutation.isPending
                ? 'Saving…'
                : editing
                  ? 'Save changes'
                  : 'Create branch'}
            </button>
          </>
        }
      >
        <form
          id="branch-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={form.handleSubmit(submit)}
          noValidate
        >
          <FormInput
            label="Name"
            required
            error={form.formState.errors.name?.message}
            {...form.register('name')}
          />
          <FormInput
            label="Code"
            required
            disabled={Boolean(editing)}
            hint={editing ? 'Branch codes cannot be changed' : 'e.g. NBO-CBD'}
            className="uppercase"
            error={form.formState.errors.code?.message}
            {...form.register('code')}
          />
          <div className="sm:col-span-2">
            <FormInput
              label="Address"
              error={form.formState.errors.address?.message}
              {...form.register('address')}
            />
          </div>
          <FormInput
            label="City"
            error={form.formState.errors.city?.message}
            {...form.register('city')}
          />
          <FormInput
            label="State / region"
            error={form.formState.errors.state?.message}
            {...form.register('state')}
          />
          <FormInput
            label="Postal code"
            error={form.formState.errors.postalCode?.message}
            {...form.register('postalCode')}
          />
          <FormInput
            label="Contact number"
            error={form.formState.errors.contactNumber?.message}
            {...form.register('contactNumber')}
          />
          <FormInput
            label="Email"
            type="email"
            error={form.formState.errors.email?.message}
            {...form.register('email')}
          />
          <FormInput
            label="Timezone"
            hint="IANA identifier, e.g. Africa/Nairobi"
            error={form.formState.errors.timezone?.message}
            {...form.register('timezone')}
          />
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
        title={statusTarget?.active ? 'Deactivate branch' : 'Activate branch'}
        message={
          statusTarget
            ? statusTarget.active
              ? `Deactivate ${statusTarget.name}? It will disappear from branch pickers and no new activity can be recorded against it.`
              : `Activate ${statusTarget.name}? Staff assigned to this branch regain access immediately.`
            : ''
        }
        confirmLabel={statusTarget?.active ? 'Deactivate' : 'Activate'}
        destructive={Boolean(statusTarget?.active)}
        loading={statusMutation.isPending}
      />
    </div>
  );
}
