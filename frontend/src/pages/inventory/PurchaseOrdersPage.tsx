import { useMemo, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { CheckCircle2, ClipboardList, PackageCheck, Plus, Trash2 } from 'lucide-react';
import {
  PageHeader,
  Pagination,
  DataTable,
  Modal,
  ConfirmationDialog,
  FormInput,
  FormSelect,
  FormTextarea,
  DatePicker,
  StatusBadge,
  ProtectedAction,
  EmptyState,
  type DataTableColumn,
} from '../../components';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDate, formatDateTime } from '../../utils/format';
import { extractErrorMessage, extractFieldErrors } from '../../utils/errors';
import {
  approvePurchaseOrder,
  createPurchaseOrder,
  getPurchaseOrder,
  listMedicineOptions,
  listPurchaseOrders,
  listSupplierOptions,
  receivePurchaseOrder,
  type PurchaseOrder,
  type PurchaseOrderItem,
  type PurchaseOrderPayload,
  type ReceivePayload,
} from './api';

const PAGE_SIZE = 20;

/* Backend `PurchaseOrderStatus` — a partial receipt stays APPROVED. */
const ORDER_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'RECEIVED', 'CANCELLED'] as const;

const APPROVABLE = new Set(['DRAFT', 'SUBMITTED']);
const RECEIVABLE = new Set(['APPROVED']);

function humanizeStatus(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/* ------------------------------------------------------------------ */
/* Create form                                                        */
/* ------------------------------------------------------------------ */

const orderSchema = z.object({
  supplierId: z
    .number({ invalid_type_error: 'Choose a supplier' })
    .int()
    .positive('Choose a supplier'),
  expectedDate: z.string().min(1, 'Choose an expected date'),
  notes: z.string().trim().max(1000).optional(),
  items: z
    .array(
      z.object({
        medicineId: z
          .number({ invalid_type_error: 'Choose a medicine' })
          .int()
          .positive('Choose a medicine'),
        quantity: z
          .number({ invalid_type_error: 'Enter a quantity' })
          .int('Use a whole number')
          .positive('Quantity must be greater than zero'),
        unitCost: z
          .number({ invalid_type_error: 'Enter a unit cost' })
          .min(0, 'Cost cannot be negative'),
      }),
    )
    .min(1, 'Add at least one item'),
});

type OrderFormValues = z.infer<typeof orderSchema>;

function CreatePurchaseOrderModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { currentBranchId } = useAuth();

  const form = useForm<OrderFormValues>({
    resolver: zodResolver(orderSchema),
    defaultValues: {
      supplierId: 0,
      expectedDate: '',
      notes: '',
      items: [{ medicineId: 0, quantity: 1, unitCost: 0 }],
    },
  });

  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'items' });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', 'options'],
    queryFn: () => listSupplierOptions(),
    enabled: open,
    staleTime: 60_000,
  });

  const medicinesQuery = useQuery({
    queryKey: ['medicines', 'options'],
    queryFn: () => listMedicineOptions(),
    enabled: open,
    staleTime: 60_000,
  });

  const watchedItems = form.watch('items');
  const total = useMemo(
    () =>
      watchedItems.reduce((sum, item) => {
        const quantity = Number.isFinite(item.quantity) ? item.quantity : 0;
        const unitCost = Number.isFinite(item.unitCost) ? item.unitCost : 0;
        return sum + quantity * unitCost;
      }, 0),
    [watchedItems],
  );

  const mutation = useMutation({
    mutationFn: (payload: PurchaseOrderPayload) => createPurchaseOrder(payload),
    onSuccess: () => {
      toast.success('Purchase order created.');
      void queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      form.reset({
        supplierId: 0,
        expectedDate: '',
        notes: '',
        items: [{ medicineId: 0, quantity: 1, unitCost: 0 }],
      });
      onClose();
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      Object.keys(fieldErrors).forEach((key) => {
        if (key === 'supplierId' || key === 'expectedDate' || key === 'notes') {
          form.setError(key, { message: fieldErrors[key] });
        }
      });
      toast.error(extractErrorMessage(error));
    },
  });

  const submit = form.handleSubmit((values) => {
    mutation.mutate({
      branchId: currentBranchId ?? undefined,
      supplierId: values.supplierId,
      expectedDate: values.expectedDate,
      notes: values.notes?.trim() || undefined,
      items: values.items.map((item) => ({
        medicineId: item.medicineId,
        quantity: item.quantity,
        unitCost: item.unitCost,
      })),
    });
  });

  const supplierOptions = [
    { value: 0, label: suppliersQuery.isLoading ? 'Loading suppliers…' : 'Select a supplier' },
    ...(suppliersQuery.data ?? []).map((supplier) => ({
      value: supplier.id,
      label: supplier.name,
    })),
  ];

  const medicineOptions = [
    { value: 0, label: medicinesQuery.isLoading ? 'Loading medicines…' : 'Select a medicine' },
    ...(medicinesQuery.data ?? []).map((medicine) => ({
      value: medicine.id,
      label: `${medicine.name}${medicine.strength ? ` · ${medicine.strength}` : ''}`,
    })),
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New purchase order"
      description="Raise an order to a supplier. Approval and receipt are gated by status."
      size="xl"
      footer={
        <div className="flex w-full flex-col items-end gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-slate-600">
            Order total ·{' '}
            <span className="font-semibold text-slate-900">{formatCurrency(total)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
              Cancel
            </button>
            <button
              type="submit"
              form="po-form"
              className="btn-primary"
              disabled={mutation.isPending || currentBranchId === null}
              title={currentBranchId === null ? 'Select a branch before raising an order' : undefined}
            >
              {mutation.isPending ? 'Creating…' : 'Create order'}
            </button>
          </div>
        </div>
      }
    >
      <form id="po-form" className="space-y-5" onSubmit={submit} noValidate>
        {currentBranchId === null ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
            Select an active branch in the header before raising a purchase order.
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormSelect
            label="Supplier"
            required
            options={supplierOptions}
            error={form.formState.errors.supplierId?.message}
            {...form.register('supplierId', { valueAsNumber: true })}
          />
          <DatePicker
            label="Expected delivery"
            required
            error={form.formState.errors.expectedDate?.message}
            {...form.register('expectedDate')}
          />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Items</h3>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => append({ medicineId: 0, quantity: 1, unitCost: 0 })}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add item
            </button>
          </div>

          <div className="space-y-3">
            {fields.map((field, index) => (
              <div
                key={field.id}
                className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-[minmax(0,2fr)_6rem_8rem_auto]"
              >
                <FormSelect
                  label="Medicine"
                  required
                  options={medicineOptions}
                  error={form.formState.errors.items?.[index]?.medicineId?.message}
                  {...form.register(`items.${index}.medicineId`, { valueAsNumber: true })}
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
                <FormInput
                  label="Unit cost"
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  error={form.formState.errors.items?.[index]?.unitCost?.message}
                  {...form.register(`items.${index}.unitCost`, { valueAsNumber: true })}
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
            ))}
          </div>

        </div>

        <FormTextarea
          label="Notes"
          rows={2}
          maxLength={1000}
          placeholder="Delivery instructions or internal reference."
          error={form.formState.errors.notes?.message}
          {...form.register('notes')}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Detail modal                                                       */
/* ------------------------------------------------------------------ */

function PurchaseOrderDetailModal({
  orderId,
  onClose,
}: {
  orderId: number | null;
  onClose: () => void;
}) {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [confirmAction, setConfirmAction] = useState<'approve' | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [receiveQuantities, setReceiveQuantities] = useState<Record<number, string>>({});
  const [receiveError, setReceiveError] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['purchase-orders', 'detail', orderId],
    queryFn: () => getPurchaseOrder(orderId as number),
    enabled: orderId !== null,
  });

  const order = detailQuery.data;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
    void queryClient.invalidateQueries({ queryKey: ['stock'] });
    void queryClient.invalidateQueries({ queryKey: ['movements'] });
    void queryClient.invalidateQueries({ queryKey: ['alerts'] });
    void queryClient.invalidateQueries({ queryKey: ['medicines'] });
  };

  const approveMutation = useMutation({
    mutationFn: () => approvePurchaseOrder(orderId as number),
    onSuccess: () => {
      toast.success('Purchase order approved.');
      setConfirmAction(null);
      invalidate();
    },
    onError: (error) => {
      setConfirmAction(null);
      toast.error(extractErrorMessage(error));
    },
  });

  const receiveMutation = useMutation({
    mutationFn: (payload: ReceivePayload) =>
      receivePurchaseOrder(orderId as number, payload),
    onSuccess: () => {
      toast.success('Receipt posted. Stock and the ledger are updated.');
      setReceiving(false);
      setReceiveQuantities({});
      setReceiveError(null);
      invalidate();
    },
    onError: (error) => setReceiveError(extractErrorMessage(error)),
  });

  const status = order?.status ?? '';
  const canApprove = hasPermission('INVENTORY_APPROVE') && APPROVABLE.has(status);
  const canReceive = hasPermission('INVENTORY_WRITE') && RECEIVABLE.has(status);

  const startReceiving = () => {
    if (!order) return;
    const next: Record<number, string> = {};
    order.items.forEach((item) => {
      if (item.id !== undefined) {
        next[item.id] = String(Math.max(0, item.quantity - (item.receivedQuantity ?? 0)));
      }
    });
    setReceiveQuantities(next);
    setReceiveError(null);
    setReceiving(true);
  };

  const submitReceipt = () => {
    if (!order) return;

    const lines: Array<{ itemId: number; receivedQuantity: number }> = [];
    let nonZero = 0;

    for (const item of order.items) {
      if (item.id === undefined) continue;
      const raw = receiveQuantities[item.id] ?? '0';
      const value = Number(raw);
      const remaining = item.quantity - (item.receivedQuantity ?? 0);

      if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
        setReceiveError('Received quantities must be whole numbers, zero or greater.');
        return;
      }
      if (value > remaining) {
        setReceiveError(
          `Cannot receive ${value} of ${item.itemName ?? 'an item'} — only ${remaining} remaining.`,
        );
        return;
      }

      if (value > 0) nonZero += 1;
      lines.push({ itemId: item.id, receivedQuantity: value });
    }

    if (nonZero === 0) {
      setReceiveError('Enter a received quantity for at least one item.');
      return;
    }

    setReceiveError(null);
    receiveMutation.mutate({ items: lines });
  };

  const columns: DataTableColumn<PurchaseOrderItem>[] = [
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
      key: 'quantity',
      header: 'Ordered',
      className: 'text-right tabular-nums',
      render: (item) => item.quantity.toLocaleString(),
    },
    {
      key: 'receivedQuantity',
      header: 'Received',
      className: 'text-right tabular-nums',
      render: (item) => (item.receivedQuantity ?? 0).toLocaleString(),
    },
    {
      key: 'unitCost',
      header: 'Unit cost',
      className: 'text-right tabular-nums',
      render: (item) => formatCurrency(item.unitCost),
    },
    {
      key: 'total',
      header: 'Line total',
      className: 'text-right tabular-nums',
      render: (item) => formatCurrency(item.total ?? item.quantity * item.unitCost),
    },
  ];

  return (
    <>
      <Modal
        open={orderId !== null}
        onClose={onClose}
        title={order ? `Purchase order ${order.orderNumber}` : 'Purchase order'}
        description={
          order
            ? `${order.supplierName} · ${order.branchName ?? `Branch #${order.branchId}`} · placed ${formatDate(
                order.orderDate,
              )}`
            : undefined
        }
        size="xl"
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Close
            </button>

            {canApprove ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() => setConfirmAction('approve')}
                disabled={receiving}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Approve
              </button>
            ) : null}

            {canReceive && !receiving ? (
              <button type="button" className="btn-primary" onClick={startReceiving}>
                <PackageCheck className="h-4 w-4" aria-hidden="true" />
                Receive
              </button>
            ) : null}

            {receiving ? (
              <button
                type="button"
                className="btn-primary"
                onClick={submitReceipt}
                disabled={receiveMutation.isPending}
              >
                {receiveMutation.isPending ? 'Posting…' : 'Post receipt'}
              </button>
            ) : null}
          </div>
        }
      >
        {detailQuery.isLoading ? (
          <div className="py-6 text-center text-sm text-slate-500">Loading order…</div>
        ) : detailQuery.isError ? (
          <p role="alert" className="py-6 text-center text-sm text-red-600">
            {extractErrorMessage(detailQuery.error)}
          </p>
        ) : order ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={order.status} label={humanizeStatus(order.status)} />
              <span className="text-xs text-slate-500">
                Expected {formatDate(order.expectedDate)}
                {order.receivedDate ? ` · received ${formatDateTime(order.receivedDate)}` : ''}
              </span>
            </div>

            <DataTable
              columns={columns}
              data={order.items}
              rowKey={(item) =>
                item.id ??
                `${item.itemName ?? 'item'}-${item.medicineId ?? 'x'}-${item.quantity}-${item.unitCost}`
              }
              dense
              emptyMessage="No lines on this order"
              emptyDescription="The order was created without items."
            />

            <div className="flex justify-end">
              <div className="text-sm text-slate-600">
                Order total ·{' '}
                <span className="text-base font-semibold text-slate-900">
                  {formatCurrency(order.totalAmount)}
                </span>
              </div>
            </div>

            {receiving ? (
              <section className="rounded-lg border border-blue-200 bg-blue-50/40 p-4">
                <h3 className="text-sm font-semibold text-slate-900">Receive items</h3>
                <p className="mt-1 text-xs text-slate-600">
                  Enter the quantity arriving now. Anything below the remaining quantity leaves the order
                  partially received.
                </p>

                <div className="mt-3 space-y-2">
                  {order.items.map((item) => {
                    if (item.id === undefined) return null;
                    const remaining = item.quantity - (item.receivedQuantity ?? 0);
                    return (
                      <div
                        key={item.id}
                        className="grid items-center gap-3 rounded-md border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,2fr)_7rem_8rem]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {item.itemName ?? `Medicine #${item.medicineId ?? '—'}`}
                          </p>
                          <p className="text-xs text-slate-500">
                            Ordered {item.quantity} · already received {item.receivedQuantity ?? 0} · remaining{' '}
                            {remaining}
                          </p>
                        </div>
                        <span className="text-xs text-slate-500 sm:text-right">
                          {formatCurrency(item.unitCost)} / unit
                        </span>
                        <FormInput
                          label="Received now"
                          type="number"
                          min={0}
                          max={remaining}
                          step={1}
                          value={receiveQuantities[item.id] ?? ''}
                          onChange={(event) =>
                            setReceiveQuantities((current) => ({
                              ...current,
                              [item.id as number]: event.target.value,
                            }))
                          }
                        />
                      </div>
                    );
                  })}
                </div>

                {receiveError ? (
                  <p role="alert" className="mt-3 text-xs font-medium text-red-600">
                    {receiveError}
                  </p>
                ) : null}
              </section>
            ) : null}

            {order.notes ? (
              <p className="rounded-md bg-slate-50 p-3 text-sm text-slate-600">{order.notes}</p>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <ConfirmationDialog
        open={confirmAction === 'approve'}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => approveMutation.mutate()}
        title="Approve purchase order"
        message="Approving locks the lines for receiving. Stock can then be received against this order."
        confirmLabel="Approve"
        loading={approveMutation.isPending}
      />

    </>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

export default function PurchaseOrdersPage() {
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(PAGE_SIZE);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);

  const ordersQuery = useQuery({
    queryKey: ['purchase-orders', { page, size, status: statusFilter }],
    queryFn: () =>
      listPurchaseOrders({
        page,
        size,
        status: statusFilter || undefined,
        sort: 'orderDate,desc',
      }),
    placeholderData: (previous) => previous,
  });

  const columns: DataTableColumn<PurchaseOrder>[] = [
    {
      key: 'orderNumber',
      header: 'Order',
      render: (row) => <span className="font-medium text-slate-900">{row.orderNumber}</span>,
    },
    {
      key: 'supplierName',
      header: 'Supplier',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-slate-800">{row.supplierName}</p>
          <p className="truncate text-xs text-slate-500">
            {row.branchName ?? `Branch #${row.branchId}`}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} label={humanizeStatus(row.status)} />,
    },
    {
      key: 'expectedDate',
      header: 'Expected',
      render: (row) => formatDate(row.expectedDate),
    },
    {
      key: 'totalAmount',
      header: 'Total',
      className: 'text-right tabular-nums',
      render: (row) => formatCurrency(row.totalAmount),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase orders"
        description="Raise, approve and receive supplier orders. Receipt writes stock and the ledger."
        actions={
          <ProtectedAction permission="INVENTORY_WRITE">
            <button type="button" className="btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New purchase order
            </button>
          </ProtectedAction>
        }
      />

      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <ClipboardList className="h-4 w-4 text-slate-400" aria-hidden="true" />
          {ordersQuery.data ? `${ordersQuery.data.totalElements.toLocaleString()} orders` : 'Loading orders…'}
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
              ...ORDER_STATUSES.map((status) => ({
                value: status,
                label: humanizeStatus(status),
              })),
            ]}
          />
        </div>
      </div>

      <DataTable
        columns={columns}
        data={ordersQuery.data?.content ?? []}
        rowKey={(row) => row.id}
        loading={ordersQuery.isLoading}
        error={ordersQuery.isError ? extractErrorMessage(ordersQuery.error) : null}
        onRetry={() => void ordersQuery.refetch()}
        emptyMessage="No purchase orders"
        emptyDescription="Raise an order to a supplier to bring stock into the branch."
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

      {ordersQuery.data ? (
        <Pagination
          page={page}
          size={size}
          totalElements={ordersQuery.data.totalElements}
          totalPages={ordersQuery.data.totalPages}
          onPageChange={setPage}
          onSizeChange={(next) => {
            setSize(next);
            setPage(0);
          }}
        />
      ) : null}

      {ordersQuery.data && ordersQuery.data.totalElements === 0 && statusFilter === '' ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white">
          <EmptyState
            icon={ClipboardList}
            title="No purchase orders yet"
            description="Create an order, approve it, then receive stock line by line."
          />
        </div>
      ) : null}

      {createOpen ? (
        <CreatePurchaseOrderModal open={createOpen} onClose={() => setCreateOpen(false)} />
      ) : null}

      {detailId !== null ? (
        <PurchaseOrderDetailModal orderId={detailId} onClose={() => setDetailId(null)} />
      ) : null}
    </div>
  );
}
