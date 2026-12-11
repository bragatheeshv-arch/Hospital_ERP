import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, Pencil } from 'lucide-react';
import { API_V1, http } from '@/api/client';
import { organizationsApi } from '@/services/organizations';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { ErrorState } from '@/components/ErrorState';
import { FormInput } from '@/components/FormInput';
import { FormTextarea } from '@/components/FormTextarea';
import { LoadingState } from '@/components/LoadingState';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { StatusBadge } from '@/components/StatusBadge';
import type { OrganizationDto, OrganizationRequest } from '@/types/domain';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';
import { formatDate } from '@/utils/format';

/**
 * Tenant administration.
 *
 * `GET /organizations/current` drives the profile card; the platform list
 * (`GET /organizations`) is shown underneath so a SUPER_ADMIN can edit any
 * tenant. Updates go through `PUT /organizations/{id}` and invalidate both
 * queries.
 */

const organizationSchema = z.object({
  name: z.string().trim().min(2, 'Enter the organization name').max(200, 'Maximum 200 characters'),
  legalName: z.string().trim().max(250, 'Maximum 250 characters'),
  contactEmail: z
    .string()
    .trim()
    .max(160, 'Maximum 160 characters')
    .email('Enter a valid email address')
    .or(z.literal('')),
  contactPhone: z.string().trim().max(40, 'Maximum 40 characters'),
  address: z.string().trim().max(400, 'Maximum 400 characters'),
  city: z.string().trim().max(100, 'Maximum 100 characters'),
  state: z.string().trim().max(100, 'Maximum 100 characters'),
  postalCode: z.string().trim().max(20, 'Maximum 20 characters'),
  country: z.string().trim().max(100, 'Maximum 100 characters'),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Use a three-letter ISO currency code'),
  timezone: z.string().trim().min(1, 'Timezone is required').max(60, 'Maximum 60 characters'),
});

type OrganizationFormValues = z.infer<typeof organizationSchema>;

function toFormValues(organization: OrganizationDto): OrganizationFormValues {
  return {
    name: organization.name,
    legalName: organization.legalName ?? '',
    contactEmail: organization.contactEmail ?? '',
    contactPhone: organization.contactPhone ?? '',
    address: organization.address ?? '',
    city: organization.city ?? '',
    state: organization.state ?? '',
    postalCode: organization.postalCode ?? '',
    country: organization.country ?? '',
    currency: organization.currency || 'USD',
    timezone: organization.timezone || 'UTC',
  };
}

function joinNonEmpty(parts: Array<string | null | undefined>, separator = ', '): string {
  const values = parts.filter((part): part is string => Boolean(part && part.trim()));
  return values.length > 0 ? values.join(separator) : '—';
}

export default function OrganizationManagement() {
  const { hasPermission } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const canWrite = hasPermission('ORG_WRITE');

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<OrganizationDto | null>(null);

  const currentQuery = useQuery({
    queryKey: ['super-admin', 'organizations', 'current'],
    queryFn: () => http.get<OrganizationDto>(`${API_V1}/organizations/current`),
  });

  const listQuery = useQuery({
    queryKey: ['super-admin', 'organizations', 'list'],
    queryFn: () => http.get<OrganizationDto[]>(`${API_V1}/organizations`),
  });

  const form = useForm<OrganizationFormValues>({
    resolver: zodResolver(organizationSchema),
    defaultValues: {
      name: '',
      legalName: '',
      contactEmail: '',
      contactPhone: '',
      address: '',
      city: '',
      state: '',
      postalCode: '',
      country: '',
      currency: 'USD',
      timezone: 'UTC',
    },
  });

  const updateMutation = useMutation({
    mutationFn: (variables: { id: number; body: Partial<OrganizationRequest> }) =>
      organizationsApi.update(variables.id, variables.body),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'organizations'] });
      push({ type: 'success', message: `${updated.name} was updated.` });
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

  function openEditor(organization: OrganizationDto) {
    setEditing(organization);
    form.reset(toFormValues(organization));
    setOpen(true);
  }

  function closeEditor() {
    setOpen(false);
    setEditing(null);
  }

  function submit(values: OrganizationFormValues) {
    if (!editing) return;
    updateMutation.mutate({
      id: editing.id,
      body: {
        name: values.name,
        legalName: values.legalName || undefined,
        contactEmail: values.contactEmail || undefined,
        contactPhone: values.contactPhone || undefined,
        address: values.address || undefined,
        city: values.city || undefined,
        state: values.state || undefined,
        postalCode: values.postalCode || undefined,
        country: values.country || undefined,
        currency: values.currency.toUpperCase(),
        timezone: values.timezone,
      },
    });
  }

  const columns: DataTableColumn<OrganizationDto>[] = [
    {
      key: 'name',
      header: 'Organization',
      render: (organization) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-900">{organization.name}</span>
            {currentQuery.data?.id === organization.id ? (
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 ring-1 ring-inset ring-blue-600/20">
                Current
              </span>
            ) : null}
          </div>
          {organization.legalName ? (
            <p className="mt-0.5 truncate text-xs text-slate-500">{organization.legalName}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'code',
      header: 'Code',
      render: (organization) => (
        <span className="font-mono text-xs text-slate-600">{organization.code}</span>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (organization) => (
        <div className="text-xs text-slate-600">
          <p>{organization.contactEmail ?? '—'}</p>
          <p className="text-slate-500">{organization.contactPhone ?? '—'}</p>
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Location',
      render: (organization) => (
        <span className="text-sm text-slate-600">
          {joinNonEmpty([organization.city, organization.country])}
        </span>
      ),
    },
    {
      key: 'currency',
      header: 'Currency',
      render: (organization) => (
        <span className="font-mono text-xs text-slate-600">{organization.currency}</span>
      ),
    },
    {
      key: 'active',
      header: 'Status',
      render: (organization) => (
        <StatusBadge
          status={organization.active ? 'ACTIVE' : 'INACTIVE'}
          label={organization.active ? 'Active' : 'Inactive'}
        />
      ),
    },
    {
      key: 'createdAt',
      header: 'Created',
      render: (organization) => (
        <span className="text-sm text-slate-600">{formatDate(organization.createdAt)}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organizations"
        description="Tenant profile, legal details and platform-wide organization list."
        breadcrumb={[{ label: 'Administration', to: '/admin' }, { label: 'Organizations' }]}
        actions={
          canWrite && currentQuery.data ? (
            <button type="button" className="btn-primary" onClick={() => openEditor(currentQuery.data)}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Edit current organization
            </button>
          ) : null
        }
      />

      <section className="card" aria-labelledby="current-organization-heading">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="current-organization-heading" className="text-sm font-semibold text-slate-900">
              Current organization
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              The tenant this session is signed in to.
            </p>
          </div>
          {canWrite && currentQuery.data ? (
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => currentQuery.data && openEditor(currentQuery.data)}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit
            </button>
          ) : null}
        </div>

        <div className="p-5">
          {currentQuery.isLoading ? (
            <LoadingState label="Loading organization" rows={4} />
          ) : currentQuery.isError ? (
            <ErrorState
              title="Could not load the organization"
              message={extractErrorMessage(currentQuery.error)}
              onRetry={() => currentQuery.refetch()}
            />
          ) : currentQuery.data ? (
            <div className="grid gap-5 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                    <Building2 className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-base font-semibold text-slate-900">
                      {currentQuery.data.name}
                    </p>
                    <p className="font-mono text-xs text-slate-500">{currentQuery.data.code}</p>
                  </div>
                </div>

                <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Legal name
                    </dt>
                    <dd className="mt-1 text-sm text-slate-700">
                      {currentQuery.data.legalName ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Contact
                    </dt>
                    <dd className="mt-1 text-sm text-slate-700">
                      {currentQuery.data.contactEmail ?? '—'}
                      <br />
                      <span className="text-slate-500">{currentQuery.data.contactPhone ?? '—'}</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Address
                    </dt>
                    <dd className="mt-1 text-sm text-slate-700">
                      {currentQuery.data.address ?? '—'}
                      <br />
                      <span className="text-slate-500">
                        {joinNonEmpty([
                          currentQuery.data.city,
                          currentQuery.data.state,
                          currentQuery.data.postalCode,
                        ])}
                      </span>
                      <br />
                      <span className="text-slate-500">{currentQuery.data.country ?? '—'}</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Locale
                    </dt>
                    <dd className="mt-1 text-sm text-slate-700">
                      {currentQuery.data.currency} · {currentQuery.data.timezone}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Status
                  </span>
                  <StatusBadge
                    status={currentQuery.data.active ? 'ACTIVE' : 'INACTIVE'}
                    label={currentQuery.data.active ? 'Active' : 'Inactive'}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-500">Created</span>
                  <span className="text-slate-700">{formatDate(currentQuery.data.createdAt)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-500">Currency</span>
                  <span className="font-mono text-xs text-slate-700">
                    {currentQuery.data.currency}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-500">Timezone</span>
                  <span className="text-slate-700">{currentQuery.data.timezone}</span>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="all-organizations-heading">
        <div>
          <h2 id="all-organizations-heading" className="text-sm font-semibold text-slate-900">
            All organizations
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Platform tenants visible to this account.
          </p>
        </div>

        <DataTable<OrganizationDto>
          columns={columns}
          data={listQuery.data ?? []}
          rowKey={(organization) => organization.id}
          loading={listQuery.isLoading}
          error={listQuery.isError ? extractErrorMessage(listQuery.error) : null}
          onRetry={() => listQuery.refetch()}
          emptyMessage="No organizations found"
          emptyDescription="Tenants created on the platform will be listed here."
          actions={
            canWrite
              ? (organization) => (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => openEditor(organization)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </button>
                )
              : undefined
          }
        />
      </section>

      <Modal
        open={open}
        onClose={closeEditor}
        title={editing ? `Edit ${editing.name}` : 'Edit organization'}
        description="Changes apply to the selected tenant immediately."
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={closeEditor}>
              Cancel
            </button>
            <button
              type="submit"
              form="organization-form"
              className="btn-primary"
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      >
        <form
          id="organization-form"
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
            label="Legal name"
            error={form.formState.errors.legalName?.message}
            {...form.register('legalName')}
          />
          <FormInput
            label="Contact email"
            type="email"
            error={form.formState.errors.contactEmail?.message}
            {...form.register('contactEmail')}
          />
          <FormInput
            label="Contact phone"
            error={form.formState.errors.contactPhone?.message}
            {...form.register('contactPhone')}
          />
          <div className="sm:col-span-2">
            <FormTextarea
              label="Address"
              rows={2}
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
            label="Country"
            error={form.formState.errors.country?.message}
            {...form.register('country')}
          />
          <FormInput
            label="Currency"
            hint="Three-letter ISO code, e.g. USD"
            maxLength={3}
            className="uppercase"
            error={form.formState.errors.currency?.message}
            {...form.register('currency')}
          />
          <FormInput
            label="Timezone"
            hint="IANA identifier, e.g. Africa/Nairobi"
            error={form.formState.errors.timezone?.message}
            {...form.register('timezone')}
          />
        </form>
      </Modal>
    </div>
  );
}
