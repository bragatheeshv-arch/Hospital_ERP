import { useMemo, useState } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  PackageCheck,
  Plus,
  Send,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  PageHeader,
  Pagination,
  DataTable,
  Modal,
  ConfirmationDialog,
  FormInput,
  FormSelect,
  FormTextarea,
  StatusBadge,
  ProtectedAction,
  EmptyState,
  type DataTableColumn,
} from '../../components';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDate, formatDateTime } from '../../utils/format';
import { extractErrorMessage, extractFieldErrors } from '../../utils/errors';
import type { BranchSummaryDto } from '../../types/domain';
import {
  approveTransfer,
  createTransfer,
  dispatchTransfer,
  getTransfer,
  listAccessibleBranches,
  listMedicineBatches,
  listMedicineOptions,
  listTransfers,
  receiveTransfer,
  rejectTransfer,
  type StockTransfer,
  type TransferItem,
  type TransferPayload,
} from './api';

const PAGE_SIZE = 20;

const TRANSFER_STATUSES = [
  'REQUESTED',
  'APPROVED',
  'DISPATCHED',
  'RECEIVED',
  'REJECTED',
  'CANCELLED',
] as const;

function humanizeStatus(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function daysUntil(value?: string | null): number | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

/* ------------------------------------------------------------------ */
/* Batch picker                                                       */
/* ------------------------------------------------------------------ */

function BatchPicker({
  medicineId,
  branchId,
  value,
  onChange,
}: {
  medicineId: number;
  branchId?: number | null;
  value: string;
  onChange: (value: string) => void;
}) {
  const batchesQuery = useQuery({
    queryKey: ['pharmacy', 'batches', medicineId],
    queryFn: () => listMedicineBatches(medicineId, branchId),
    enabled: medicineId > 0,
    staleTime: 60_000,
  });

  const usable = useMemo(
    () =>
      (batchesQuery.data ?? []).filter((batch) => {
        const days = daysUntil(batch.expiryDate);
        return (batch.quantity ?? 0) > 0 && (days === null || days >= 0);
      }),
    [batchesQuery.data],
  );

  return (
    <FormSelect
      label="Batch"
      disabled={medicineId <= 0 || batchesQuery.isLoading}
      options={[
        {
          value: '',
          label:
            medicineId <= 0
              ? 'Choose a medicine first'
              : batchesQuery.isLoading
                ? 'Loading batches…'
                : usable.length === 0
                  ? 'Any batch (none tracked)'
                  : 'Any available batch',
        },
        ...usable.map((batch) => ({
          value: batch.id,
          label: `${batch.batchNumber ?? `Batch ${batch.id}`} · ${formatDate(batch.expiryDate)} · ${
            batch.quantity ?? 0
          } available`,
        })),
      ]}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Create form                                                        */
/* ------------------------------------------------------------------ */

const transferSchema = z.object({
  toBranchId: z
    .number({ invalid_type_error: 'Choose a destination branch' })
    .int()
    .positive('Choose a destination branch'),
  notes: z.string().trim().max(1000).optional(),
  items: z
    .array(
      z.object({
        medicineId: z
          .number({ invalid_type_error: 'Choose a medicine' })
          .int()
          .positive('Choose a medicine'),
        batchId: z.number().int().positive().optional(),
        quantity: z
          .number({ invalid_type_error: 'Enter a quantity' })
          .int('Use a whole number')
          .positive('Quantity must be greater than zero'),
      }),
    )
    .min(1, 'Add at least one item'),
});

type TransferFormValues = z.infer<typeof transferSchema>;

function CreateTransferModal({
  open,
  fromBranchId,
  branches,
  onClose,
}: {
  open: boolean;
  fromBranchId: number;
  branches: BranchSummaryDto[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const form = useForm<TransferFormValues>({
    resolver: zodResolver(transferSchema),
    defaultValues: {
      toBranchId: 0,
      notes: '',
      items: [{ medicineId: 0, quantity: 1 }],
    },
  });

  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'items' });
  const watchedItems = form.watch('items');

  const medicinesQuery = useQuery({
    queryKey: ['medicines', 'options'],
    queryFn: () => listMedicineOptions(),
    enabled: open,
    staleTime: 60_000,
  });

  const medicineOptions = [
    { value: 0, label: medicinesQuery.isLoading ? 'Loading medicines…' : 'Select a medicine' },
    ...(medicinesQuery.data ?? []).map((medicine) => ({
      value: medicine.id,
      label: `${medicine.name}${medicine.strength ? ` · ${medicine.strength}` : ''}`,
    })),
  ];

  const destinationOptions = branches
    .filter((branch) => branch.id !== fromBranchId)
    .map((branch) => ({ value: branch.id, label: `${branch.name} · ${branch.code}` }));

  const mutation = useMutation({
    mutationFn: (payload: TransferPayload) => createTransfer(payload),
    onSuccess: () => {
      toast.success('Transfer request submitted.');
      void queryClient.invalidateQueries({ queryKey: ['transfers'] });
      form.reset({
        toBranchId: 0,
        notes: '',
        items: [{ medicineId: 0, quantity: 1 }],
      });
      onClose();
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      Object.keys(fieldErrors).forEach((key) => {
        if (key === 'toBranchId' || key === 'notes') {
          form.setError(key, { message: fieldErrors[key] });
        }
      });
      toast.error(extractErrorMessage(error));
    },
  });

  const submit = form.handleSubmit((values) => {
    mutation.mutate({
      fromBranchId,
      toBranchId: values.toBranchId,
      notes: values.notes?.trim() || undefined,
      items: values.items.map((item) => ({
        medicineId: item.medicineId,
        batchId: item.batchId,
        quantity: item.quantity,
      })),
    });
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New stock transfer"
      description="Request stock from the active branch to another accessible branch. Approval and dispatch follow."
      size="xl"
      footer={
        <div className="flex w-full flex-col items-end gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-slate-600">
            {fields.length} line{fields.length === 1 ? '' : 's'}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
              Cancel
            </button>
            <button type="submit" form="transfer-form" className="btn-primary" disabled={mutation.isPending}>
              {mutation.isPending ? 'Submitting…' : 'Request transfer'}
            </button>
          </div>
        </div>
      }
    >
      <form id="transfer-form" className="space-y-5" onSubmit={submit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormInput
            label="From branch"
            value={branches.find((branch) => branch.id === fromBranchId)?.name ?? `Branch #${fromBranchId}`}
            disabled
            readOnly
          />
          <FormSelect
            label="To branch"
            required
            options={[
              {
                value: 0,
                label: destinationOptions.length === 0 ? 'No other accessible branches' : 'Select destination',
              },
              ...destinationOptions,
            ]}
            error={form.formState.errors.toBranchId?.message}
            {...form.register('toBranchId', { valueAsNumber: true })}
          />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Items</h3>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => append({ medicineId: 0, quantity: 1, batchId: undefined })}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add item
            </button>
          </div>

          <div className="space-y-3">
            {fields.map((field, index) => {
              const watchedMedicineId = watchedItems[index]?.medicineId ?? 0;
              const medicineRegister = form.register(`items.${index}.medicineId`, {
                valueAsNumber: true,
              });

              return (
                <div
                  key={field.id}
                  className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_7rem_auto]"
                >
                  <FormSelect
                    label="Medicine"
                    required
                    options={medicineOptions}
                    error={form.formState.errors.items?.[index]?.medicineId?.message}
                    {...medicineRegister}
                    onChange={(event) => {
                      void medicineRegister.onChange(event);
                      form.setValue(`items.${index}.batchId`, undefined);
                    }}
                  />

                  <Controller
                    control={form.control}
                    name={`items.${index}.batchId`}
                    render={({ field: batchField }) => (
                      <BatchPicker
                        medicineId={watchedMedicineId}
                        branchId={fromBranchId}
                        value={batchField.value === undefined ? '' : String(batchField.value)}
                        onChange={(value) =>
                          batchField.onChange(value === '' ? undefined : Number(value))
                        }
                      />
                    )}
                  />

                  <FormInput
                    label="Quantity"
                    type="number"
                    min={1}
                    step={1}
                    required
                    error={form.formState.errors.items?.[index]?.quantity?.message}
                    {...form.register(`items.${index}.quantity`, { valueAsNumber: true })}
                  />

                  <div className="flex items-end">
                    <button
                      type="button"
                      className="btn-ghost btn-sm text-red-600"
                      onClick={() => remove(index)}
                      disabled={fields.length === 1}
                      aria-label="Remove item"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <FormTextarea
          label="Notes"
          rows={2}
          maxLength={1000}
          placeholder="Reason for the transfer, handling instructions or reference."
          error={form.formState.errors.notes?.message}
          {...form.register('notes')}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Reject dialog                                                      */
/* ------------------------------------------------------------------ */

const rejectSchema = z.object({
  reason: z.string().trim().min(1, 'A rejection reason is required').max(1000),
});

type RejectFormValues = z.infer<typeof rejectSchema>;

function RejectTransferModal({
  transferId,
  onClose,
}: {
  transferId: number | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const form = useForm<RejectFormValues>({
    resolver: zodResolver(rejectSchema),
    defaultValues: { reason: '' },
  });

  const mutation = useMutation({
    mutationFn: (reason: string) => rejectTransfer(transferId as number, reason),
    onSuccess: () => {
      toast.success('Transfer rejected.');
      void queryClient.invalidateQueries({ queryKey: ['transfers'] });
      form.reset();
      onClose();
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });

  return (
    <Modal
      open={transferId !== null}
      onClose={onClose}
      title="Reject transfer"
      description="The requesting branch sees the reason on the transfer record."
      size="md"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button
            type="submit"
            form="reject-transfer-form"
            className="btn-danger"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? 'Rejecting…' : 'Reject transfer'}
          </button>
        </>
      }
    >
      <form
        id="reject-transfer-form"
        onSubmit={form.handleSubmit((values) => mutation.mutate(values.reason.trim()))}
        noValidate
      >
        <FormTextarea
          label="Reason"
          required
          rows={4}
          maxLength={1000}
          placeholder="Why is this transfer being rejected?"
          error={form.formState.errors.reason?.message}
          {...form.register('reason')}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Timeline                                                           */
/* ------------------------------------------------------------------ */

function TransferTimeline({ transfer }: { transfer: StockTransfer }) {
  const rejected = transfer.status === 'REJECTED';
  const steps = [
    {
      label: 'Requested',
      at: transfer.requestedAt ?? transfer.createdAt,
      reached: true,
    },
    {
      label: 'Approved',
      at: transfer.approvedAt,
      reached: Boolean(transfer.approvedAt),
    },
    {
      label: 'Dispatched',
      at: transfer.dispatchedAt,
      reached: Boolean(transfer.dispatchedAt),
    },
    {
      label: 'Received',
      at: transfer.receivedAt,
      reached: Boolean(transfer.receivedAt),
    },
  ];

  return (
    <ol className="space-y-0">
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        return (
          <li key={step.label} className="relative flex gap-3 pb-4 last:pb-0">
            {!isLast ? (
              <span
                className={`absolute left-[0.4rem] top-4 h-full w-px ${
                  step.reached ? 'bg-blue-200' : 'bg-slate-200'
                }`}
                aria-hidden="true"
              />
            ) : null}
            <span
              className={`relative z-10 mt-1 h-3.5 w-3.5 shrink-0 rounded-full ring-4 ${
                step.reached
                  ? 'bg-blue-600 ring-blue-100'
                  : 'bg-slate-300 ring-slate-100'
              }`}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p
                className={`text-sm font-medium ${
                  step.reached ? 'text-slate-900' : 'text-slate-400'
                }`}
              >
                {step.label}
              </p>
              <p className="text-xs text-slate-500">
                {step.at ? formatDateTime(step.at) : 'Pending'}
              </p>
            </div>
          </li>
        );
      })}

      {rejected ? (
        <li className="flex gap-3">
          <span className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full bg-red-600 ring-4 ring-red-100" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-red-700">Rejected</p>
            <p className="text-xs text-slate-500">
              {transfer.updatedAt ? formatDateTime(transfer.updatedAt) : '—'}
              {transfer.notes ? ` · ${transfer.notes}` : ''}
            </p>
          </div>
        </li>
      ) : null}
    </ol>
  );
}

/* ------------------------------------------------------------------ */
/* Detail modal                                                       */
/* ------------------------------------------------------------------ */

type TransferAction = 'approve' | 'dispatch' | 'receive';

function TransferDetailModal({
  transferId,
  onClose,
}: {
  transferId: number | null;
  onClose: () => void;
}) {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [confirmAction, setConfirmAction] = useState<TransferAction | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['transfers', 'detail', transferId],
    queryFn: () => getTransfer(transferId as number),
    enabled: transferId !== null,
  });

  const transfer = detailQuery.data;
  const status = transfer?.status ?? '';

  const actionMutation = useMutation({
    mutationFn: (action: TransferAction) =>
      action === 'approve'
        ? approveTransfer(transferId as number)
        : action === 'dispatch'
          ? dispatchTransfer(transferId as number)
          : receiveTransfer(transferId as number),
    onSuccess: (_data, action) => {
      const labels: Record<TransferAction, string> = {
        approve: 'Transfer approved.',
        dispatch: 'Transfer dispatched.',
        receive: 'Transfer received and stock credited.',
      };
      toast.success(labels[action]);
      setConfirmAction(null);
      void queryClient.invalidateQueries({ queryKey: ['transfers'] });
      void queryClient.invalidateQueries({ queryKey: ['stock'] });
      void queryClient.invalidateQueries({ queryKey: ['movements'] });
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      void queryClient.invalidateQueries({ queryKey: ['medicines'] });
      void queryClient.invalidateQueries({ queryKey: ['pharmacy', 'batches'] });
    },
    onError: (error) => {
      setConfirmAction(null);
      toast.error(extractErrorMessage(error));
    },
  });

  const canApprove = hasPermission('INVENTORY_APPROVE') && status === 'REQUESTED';
  const canReject = hasPermission('INVENTORY_APPROVE') && status === 'REQUESTED';
  const canDispatch = hasPermission('INVENTORY_WRITE') && status === 'APPROVED';
  const canReceive = hasPermission('INVENTORY_WRITE') && status === 'DISPATCHED';

  const columns: DataTableColumn<TransferItem>[] = [
    {
      key: 'itemName',
      header: 'Item',
      render: (item) => (
        <span className="font-medium text-slate-900">
          {item.itemName ?? (item.medicineId ? `Medicine #${item.medicineId}` : '—')}
        </span>
      ),
    },
    {
      key: 'batchNumber',
      header: 'Batch',
      render: (item) => item.batchNumber || <span className="text-slate-400">Any</span>,
    },
    {
      key: 'quantity',
      header: 'Requested',
      className: 'text-right tabular-nums',
      render: (item) => item.quantity.toLocaleString(),
    },
    {
      key: 'receivedQuantity',
      header: 'Received',
      className: 'text-right tabular-nums',
      render: (item) =>
        item.receivedQuantity === null || item.receivedQuantity === undefined
          ? '—'
          : item.receivedQuantity.toLocaleString(),
    },
  ];

  const actionCopy: Record<TransferAction, { title: string; message: string; label: string }> = {
    approve: {
      title: 'Approve transfer',
      message: 'Approving unlocks dispatch. Stock leaves the source branch when dispatched.',
      label: 'Approve',
    },
    dispatch: {
      title: 'Dispatch transfer',
      message: 'This decrements the source branch and marks the stock in transit.',
      label: 'Dispatch',
    },
    receive: {
      title: 'Receive transfer',
      message: 'This credits the destination branch and closes the transfer.',
      label: 'Receive',
    },
  };

  return (
    <>
      <Modal
        open={transferId !== null}
        onClose={onClose}
        title={transfer ? `Transfer ${transfer.transferNumber}` : 'Stock transfer'}
        description={
          transfer
            ? `${transfer.fromBranchName ?? `Branch #${transfer.fromBranchId}`} → ${
                transfer.toBranchName ?? `Branch #${transfer.toBranchId}`
              } · requested ${formatDate(transfer.requestedAt ?? transfer.createdAt)}`
            : undefined
        }
        size="xl"
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Close
            </button>

            {canReject ? (
              <button type="button" className="btn-danger" onClick={() => setRejectOpen(true)}>
                <XCircle className="h-4 w-4" aria-hidden="true" />
                Reject
              </button>
            ) : null}

            {canApprove ? (
              <button type="button" className="btn-primary" onClick={() => setConfirmAction('approve')}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Approve
              </button>
            ) : null}

            {canDispatch ? (
              <button type="button" className="btn-primary" onClick={() => setConfirmAction('dispatch')}>
                <Send className="h-4 w-4" aria-hidden="true" />
                Dispatch
              </button>
            ) : null}

            {canReceive ? (
              <button type="button" className="btn-primary" onClick={() => setConfirmAction('receive')}>
                <PackageCheck className="h-4 w-4" aria-hidden="true" />
                Receive
              </button>
            ) : null}
          </div>
        }
      >
        {detailQuery.isLoading ? (
          <div className="py-6 text-center text-sm text-slate-500">Loading transfer…</div>
        ) : detailQuery.isError ? (
          <p role="alert" className="py-6 text-center text-sm text-red-600">
            {extractErrorMessage(detailQuery.error)}
          </p>
        ) : transfer ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={transfer.status} label={humanizeStatus(transfer.status)} />
              <span className="text-xs text-slate-500">
                {transfer.items.length} item{transfer.items.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <DataTable
                columns={columns}
                data={transfer.items}
                rowKey={(item) =>
                  item.id ??
                  `${item.itemName ?? 'item'}-${item.medicineId ?? 'x'}-${item.quantity}`
                }
                dense
                emptyMessage="No items on this transfer"
                emptyDescription="The transfer was created without stock lines."
              />

              <section className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Clock className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  Status timeline
                </h3>
                <TransferTimeline transfer={transfer} />
              </section>
            </div>

            {transfer.notes ? (
              <p className="rounded-md bg-slate-50 p-3 text-sm text-slate-600">{transfer.notes}</p>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <ConfirmationDialog
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => {
          if (confirmAction) actionMutation.mutate(confirmAction);
        }}
        title={confirmAction ? actionCopy[confirmAction].title : 'Confirm'}
        message={confirmAction ? actionCopy[confirmAction].message : ''}
        confirmLabel={confirmAction ? actionCopy[confirmAction].label : 'Confirm'}
        destructive={false}
        loading={actionMutation.isPending}
      />

      <RejectTransferModal
        transferId={rejectOpen ? transferId : null}
        onClose={() => setRejectOpen(false)}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

export default function StockTransfersPage() {
  const { currentBranchId } = useAuth();
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(PAGE_SIZE);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'accessible'],
    queryFn: () => listAccessibleBranches(),
    staleTime: 5 * 60_000,
  });
  const branches = branchesQuery.data ?? [];

  const transfersQuery = useQuery({
    queryKey: ['transfers', { page, size, status: statusFilter }],
    queryFn: () =>
      listTransfers({
        page,
        size,
        status: statusFilter || undefined,
        sort: 'requestedAt,desc',
      }),
    placeholderData: (previous) => previous,
  });

  const columns: DataTableColumn<StockTransfer>[] = [
    {
      key: 'transferNumber',
      header: 'Transfer',
      render: (row) => <span className="font-medium text-slate-900">{row.transferNumber}</span>,
    },
    {
      key: 'route',
      header: 'Route',
      render: (row) => (
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-slate-700">
            {row.fromBranchName ?? `Branch #${row.fromBranchId}`}
          </span>
          <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          <span className="truncate text-slate-700">
            {row.toBranchName ?? `Branch #${row.toBranchId}`}
          </span>
        </div>
      ),
    },
    {
      key: 'items',
      header: 'Items',
      className: 'text-right tabular-nums',
      render: (row) => (row.items?.length ?? 0).toLocaleString(),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} label={humanizeStatus(row.status)} />,
    },
    {
      key: 'requestedAt',
      header: 'Requested',
      render: (row) => formatDate(row.requestedAt ?? row.createdAt),
    },
  ];

  const canCreate = currentBranchId !== null && branches.length > 1;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stock transfers"
        description="Move stock between branches with approval, dispatch and receipt checkpoints."
        actions={
          <ProtectedAction permission="INVENTORY_WRITE">
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => setCreateOpen(true)}
              disabled={!canCreate}
              title={
                canCreate ? undefined : 'A destination branch must be accessible from the active branch.'
              }
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New transfer
            </button>
          </ProtectedAction>
        }
      />

      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <Truck className="h-4 w-4 text-slate-400" aria-hidden="true" />
          {transfersQuery.data
            ? `${transfersQuery.data.totalElements.toLocaleString()} transfers`
            : 'Loading transfers…'}
        </div>
        <div className="w-full sm:w-56">
          <FormSelect
            label="Status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(0);
            }}
            options={[
              { value: '', label: 'All statuses' },
              ...TRANSFER_STATUSES.map((status) => ({
                value: status,
                label: humanizeStatus(status),
              })),
            ]}
          />
        </div>
      </div>

      <DataTable
        columns={columns}
        data={transfersQuery.data?.content ?? []}
        rowKey={(row) => row.id}
        loading={transfersQuery.isLoading}
        error={transfersQuery.isError ? extractErrorMessage(transfersQuery.error) : null}
        onRetry={() => void transfersQuery.refetch()}
        emptyMessage="No stock transfers"
        emptyDescription="Raise a transfer to rebalance stock between branches."
        onRowClick={(row) => setDetailId(row.id)}
        actions={(row) => (
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={(event) => {
              event.stopPropagation();
              setDetailId(row.id);
            }}
          >
            Open
          </button>
        )}
      />

      {transfersQuery.data ? (
        <Pagination
          page={page}
          size={size}
          totalElements={transfersQuery.data.totalElements}
          totalPages={transfersQuery.data.totalPages}
          onPageChange={setPage}
          onSizeChange={(next) => {
            setSize(next);
            setPage(0);
          }}
        />
      ) : null}

      {transfersQuery.data && transfersQuery.data.totalElements === 0 && statusFilter === '' ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white">
          <EmptyState
            icon={ArrowLeftRight}
            title="No transfers yet"
            description="Transfers track stock from request through receipt, with rejection reasons preserved."
          />
        </div>
      ) : null}

      {createOpen && currentBranchId !== null ? (
        <CreateTransferModal
          open={createOpen}
          fromBranchId={currentBranchId}
          branches={branches}
          onClose={() => setCreateOpen(false)}
        />
      ) : null}

      {detailId !== null ? (
        <TransferDetailModal transferId={detailId} onClose={() => setDetailId(null)} />
      ) : null}
    </div>
  );
}
