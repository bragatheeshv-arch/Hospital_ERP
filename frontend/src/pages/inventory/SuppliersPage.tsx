import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Truck } from 'lucide-react';
import {
  PageHeader,
  SearchBar,
  Pagination,
  DataTable,
  Modal,
  FormInput,
  FormTextarea,
  FormSelect,
  StatusBadge,
  ProtectedAction,
  type DataTableColumn,
} from '../../components';
import { useToast } from '../../context/ToastContext';
import { useDebounce } from '../../hooks/useDebounce';
import { formatDate } from '../../utils/format';
import { extractErrorMessage, extractFieldErrors } from '../../utils/errors';
import {
  createSupplier,
  listSuppliers,
  updateSupplier,
  type SupplierRow,
} from './api';

const PAGE_SIZE = 20;

interface SupplierPayload {
  name: string;
  code?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  paymentTerms?: string;
  active: boolean;
}

const supplierSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required').max(200),
  code: z.string().trim().max(40).optional(),
  contactPerson: z.string().trim().max(160).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z
    .union([z.literal(''), z.string().trim().email('Enter a valid email address')])
    .optional(),
  address: z.string().trim().max(400).optional(),
  paymentTerms: z.string().trim().max(120).optional(),
  active: z.boolean(),
});

type SupplierFormValues = z.infer<typeof supplierSchema>;

function supplierDefaults(supplier: SupplierRow | null): SupplierFormValues {
  return {
    name: supplier?.name ?? '',
    code: supplier?.code ?? '',
    contactPerson: supplier?.contactPerson ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    address: supplier?.address ?? '',
    paymentTerms: supplier?.paymentTerms ?? '',
    active: supplier?.active ?? true,
  };
}

function blankToUndefined(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function SupplierFormModal({
  supplier,
  onClose,
}: {
  supplier: SupplierRow | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const form = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierSchema),
    defaultValues: supplierDefaults(supplier),
  });

  const mutation = useMutation({
    mutationFn: (payload: SupplierPayload) =>
      supplier ? updateSupplier(supplier.id, payload) : createSupplier(payload),
    onSuccess: () => {
      toast.success(supplier ? 'Supplier updated.' : 'Supplier created.');
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      onClose();
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      (Object.keys(fieldErrors) as Array<keyof SupplierFormValues>).forEach((key) => {
        if (key in supplierSchema.shape) {
          form.setError(key, { message: fieldErrors[String(key)] });
        }
      });
      toast.error(extractErrorMessage(error));
    },
  });

  const submit = form.handleSubmit((values) => {
    mutation.mutate({
      name: values.name.trim(),
      code: blankToUndefined(values.code),
      contactPerson: blankToUndefined(values.contactPerson),
      phone: blankToUndefined(values.phone),
      email: blankToUndefined(values.email),
      address: blankToUndefined(values.address),
      paymentTerms: blankToUndefined(values.paymentTerms),
      active: values.active,
    });
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={supplier ? 'Edit supplier' : 'New supplier'}
      description="Suppliers receive purchase orders and are shared across the organization."
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button type="submit" form="supplier-form" className="btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : supplier ? 'Save changes' : 'Create supplier'}
          </button>
        </>
      }
    >
      <form id="supplier-form" className="space-y-4" onSubmit={submit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormInput
            label="Supplier name"
            required
            placeholder="e.g. Zenith Pharmaceuticals"
            error={form.formState.errors.name?.message}
            {...form.register('name')}
          />
          <FormInput
            label="Code"
            placeholder="e.g. SUP-ZEN"
            error={form.formState.errors.code?.message}
            {...form.register('code')}
          />
          <FormInput
            label="Contact person"
            placeholder="Primary representative"
            error={form.formState.errors.contactPerson?.message}
            {...form.register('contactPerson')}
          />
          <FormInput
            label="Phone"
            type="tel"
            placeholder="+1 555 0100"
            error={form.formState.errors.phone?.message}
            {...form.register('phone')}
          />
          <FormInput
            label="Email"
            type="email"
            placeholder="orders@supplier.example"
            error={form.formState.errors.email?.message}
            {...form.register('email')}
          />
          <FormInput
            label="Payment terms"
            placeholder="e.g. Net 30"
            error={form.formState.errors.paymentTerms?.message}
            {...form.register('paymentTerms')}
          />
        </div>

        <FormTextarea
          label="Address"
          rows={2}
          maxLength={400}
          placeholder="Billing and delivery address"
          error={form.formState.errors.address?.message}
          {...form.register('address')}
        />

        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="h-4 w-4 accent-blue-600"
            {...form.register('active')}
          />
          Active supplier
        </label>
      </form>
    </Modal>
  );
}

export default function SuppliersPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [activeFilter, setActiveFilter] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(PAGE_SIZE);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierRow | null>(null);

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', { page, size, search: debouncedSearch, active: activeFilter }],
    queryFn: () =>
      listSuppliers({
        page,
        size,
        sort: 'name,asc',
        search: debouncedSearch.trim() || undefined,
        active: activeFilter === '' ? undefined : activeFilter === 'active',
      }),
    placeholderData: (previous) => previous,
  });

  const toggleMutation = useMutation({
    mutationFn: (supplier: SupplierRow) =>
      updateSupplier(supplier.id, {
        name: supplier.name,
        code: supplier.code ?? undefined,
        contactPerson: supplier.contactPerson ?? undefined,
        phone: supplier.phone ?? undefined,
        email: supplier.email ?? undefined,
        address: supplier.address ?? undefined,
        paymentTerms: supplier.paymentTerms ?? undefined,
        active: !supplier.active,
      } satisfies SupplierPayload),
    onSuccess: (_data, supplier) => {
      toast.success(supplier.active ? 'Supplier deactivated.' : 'Supplier activated.');
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });

  const columns: DataTableColumn<SupplierRow>[] = [
    {
      key: 'name',
      header: 'Supplier',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{row.name}</p>
          <p className="truncate text-xs text-slate-500">
            {row.code ? row.code : 'No code'}
            {row.createdAt ? ` · added ${formatDate(row.createdAt)}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'contactPerson',
      header: 'Contact',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-slate-800">{row.contactPerson || '—'}</p>
          <p className="truncate text-xs text-slate-500">{row.phone || '—'}</p>
        </div>
      ),
    },
    {
      key: 'email',
      header: 'Email',
      render: (row) =>
        row.email ? (
          <a
            className="font-medium text-blue-600 hover:text-blue-700 hover:underline"
            href={`mailto:${row.email}`}
          >
            {row.email}
          </a>
        ) : (
          <span className="text-slate-400">—</span>
        ),
    },
    {
      key: 'address',
      header: 'Address',
      render: (row) => (
        <span className="line-clamp-2 max-w-xs text-slate-600">{row.address || '—'}</span>
      ),
    },
    {
      key: 'paymentTerms',
      header: 'Terms',
      render: (row) => row.paymentTerms || <span className="text-slate-400">—</span>,
    },
    {
      key: 'active',
      header: 'Status',
      render: (row) => <StatusBadge status={row.active ? 'ACTIVE' : 'INACTIVE'} />,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Suppliers"
        description="Vendor directory used by purchase orders and stock receipts."
        actions={
          <ProtectedAction permission="INVENTORY_WRITE">
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New supplier
            </button>
          </ProtectedAction>
        }
      />

      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end">
        <SearchBar
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(0);
          }}
          placeholder="Search suppliers by name, code or contact…"
        />
        <div className="w-full sm:w-44">
          <FormSelect
            label="Status"
            value={activeFilter}
            onChange={(event) => {
              setActiveFilter(event.target.value);
              setPage(0);
            }}
            options={[
              { value: '', label: 'All suppliers' },
              { value: 'active', label: 'Active only' },
              { value: 'inactive', label: 'Inactive only' },
            ]}
          />
        </div>
      </div>

      <DataTable
        columns={columns}
        data={suppliersQuery.data?.content ?? []}
        rowKey={(row) => row.id}
        loading={suppliersQuery.isLoading}
        error={suppliersQuery.isError ? extractErrorMessage(suppliersQuery.error) : null}
        onRetry={() => void suppliersQuery.refetch()}
        emptyMessage="No suppliers"
        emptyDescription="Create the first supplier to start raising purchase orders."
        actions={(row) => (
          <div className="flex items-center justify-end gap-1">
            <ProtectedAction permission="INVENTORY_WRITE">
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => {
                  setEditing(row);
                  setModalOpen(true);
                }}
              >
                Edit
              </button>
              <button
                type="button"
                className="btn-ghost btn-sm"
                disabled={toggleMutation.isPending}
                onClick={() => toggleMutation.mutate(row)}
              >
                {row.active ? 'Deactivate' : 'Activate'}
              </button>
            </ProtectedAction>
          </div>
        )}
      />

      {suppliersQuery.data ? (
        <Pagination
          page={page}
          size={size}
          totalElements={suppliersQuery.data.totalElements}
          totalPages={suppliersQuery.data.totalPages}
          onPageChange={setPage}
          onSizeChange={(next) => {
            setSize(next);
            setPage(0);
          }}
        />
      ) : null}

      {suppliersQuery.data && suppliersQuery.data.content.length === 0 && !suppliersQuery.isLoading ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white">
          <div className="flex flex-col items-center px-6 py-8 text-center">
            <Truck className="h-6 w-6 text-slate-400" aria-hidden="true" />
            <p className="mt-2 text-sm text-slate-500">
              Suppliers you add become available in the purchase-order composer.
            </p>
          </div>
        </div>
      ) : null}

      {modalOpen ? (
        <SupplierFormModal
          supplier={editing}
          onClose={() => {
            setModalOpen(false);
            setEditing(null);
          }}
        />
      ) : null}
    </div>
  );
}
