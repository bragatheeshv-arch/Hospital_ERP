import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CalendarClock,
  Package,
  PackageSearch,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import {
  PageHeader,
  DashboardCard,
  SearchBar,
  DataTable,
  Pagination,
  Modal,
  FormInput,
  FormSelect,
  FormTextarea,
  DatePicker,
  FilterPanel,
  ProtectedAction,
  LoadingState,
  EmptyState,
  ErrorState,
  type DataTableColumn,
} from '../../components';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDebounce } from '../../hooks/useDebounce';
import { formatCurrency, formatDate, formatDateTime } from '../../utils/format';
import { extractErrorMessage, extractFieldErrors } from '../../utils/errors';
import {
  adjustStock,
  getStockRows,
  listAccessibleBranches,
  listMovements,
  type AdjustmentPayload,
  type MovementRow,
  type StockBatchRow,
  type StockRow,
} from './api';

/* ------------------------------------------------------------------ */
/* Contracts                                                          */
/* ------------------------------------------------------------------ */

const ADJUSTMENT_REASONS = [
  'COUNT_CORRECTION',
  'DAMAGE',
  'EXPIRY',
  'RETURN',
  'OTHER',
] as const;

const MOVEMENT_TYPES = [
  'DISPENSING',
  'PURCHASE_RECEIPT',
  'ADJUSTMENT',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'RETURN',
] as const;

const EXPIRY_WINDOW_DAYS = 90;

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

function daysUntil(value?: string | null): number | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

function isExpiringSoon(value?: string | null): boolean {
  const days = daysUntil(value);
  return days !== null && days <= EXPIRY_WINDOW_DAYS;
}

function stockQuantity(row: StockRow): number {
  return row.totalQuantity ?? (row.batches ?? []).reduce((sum, batch) => sum + (batch.quantity ?? 0), 0);
}

function stockValue(row: StockRow): number {
  if (typeof row.totalValue === 'number') return row.totalValue;
  const unitPrice = row.sellingPrice ?? row.unitPrice ?? 0;
  return stockQuantity(row) * unitPrice;
}

type Tone = 'green' | 'amber' | 'red' | 'slate';

function statusOf(row: StockRow): { label: string; tone: Tone } {
  const normalized = row.status?.toUpperCase();
  if (normalized === 'OUT_OF_STOCK' || normalized === 'OUT') {
    return { label: 'Out of stock', tone: 'red' };
  }
  if (normalized === 'LOW_STOCK' || normalized === 'LOW') {
    return { label: 'Low stock', tone: 'amber' };
  }
  if (normalized === 'OK' || normalized === 'IN_STOCK') {
    return { label: 'In stock', tone: 'green' };
  }
  if (normalized === 'EXPIRED') return { label: 'Expired', tone: 'red' };

  const quantity = stockQuantity(row);
  const reorder = row.reorderLevel ?? 0;
  if (quantity <= 0) return { label: 'Out of stock', tone: 'red' };
  if (reorder > 0 && quantity <= reorder) return { label: 'Low stock', tone: 'amber' };
  return { label: 'In stock', tone: 'green' };
}

const toneClass: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
  slate: 'bg-slate-100 text-slate-600 ring-slate-500/20',
};

function StatusPill({ row }: { row: StockRow }) {
  const state = statusOf(row);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${toneClass[state.tone]}`}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
          state.tone === 'green'
            ? 'bg-emerald-500'
            : state.tone === 'amber'
              ? 'bg-amber-500'
              : state.tone === 'red'
                ? 'bg-red-500'
                : 'bg-slate-400'
        }`}
        aria-hidden="true"
      />
      {state.label}
    </span>
  );
}

function ExpiryChip({ value }: { value?: string | null }) {
  const days = daysUntil(value);
  const critical = days !== null && days < 60;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium tabular-nums ring-1 ring-inset ${
        critical ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-slate-50 text-slate-600 ring-slate-200'
      }`}
    >
      <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
      {formatDate(value)}
      {days !== null && days < 0 ? ' · expired' : days !== null && days < 60 ? ` · ${days}d` : ''}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Adjustment form                                                    */
/* ------------------------------------------------------------------ */

const adjustmentSchema = z.object({
  medicineId: z
    .number({ invalid_type_error: 'Choose a medicine' })
    .int()
    .positive('Choose a medicine'),
  batchId: z.number().int().positive().optional(),
  quantityDelta: z
    .number({ invalid_type_error: 'Enter a quantity' })
    .int('Use a whole number')
    .refine((value) => value !== 0, 'Quantity cannot be zero'),
  reason: z.string().min(1, 'Choose a reason'),
  notes: z.string().trim().max(500).optional(),
});

type AdjustmentFormValues = z.infer<typeof adjustmentSchema>;

function AdjustStockModal({
  open,
  rows,
  branchId,
  onClose,
}: {
  open: boolean;
  rows: StockRow[];
  branchId: number | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const form = useForm<AdjustmentFormValues>({
    resolver: zodResolver(adjustmentSchema),
    defaultValues: {
      medicineId: 0,
      batchId: undefined,
      quantityDelta: 1,
      reason: 'COUNT_CORRECTION',
      notes: '',
    },
  });

  const medicineId = form.watch('medicineId');
  const selectedRow = rows.find((row) => row.medicineId === medicineId);
  const batches = selectedRow?.batches ?? [];

  const mutation = useMutation({
    mutationFn: (payload: AdjustmentPayload) => adjustStock({ ...payload, branchId: branchId ?? undefined }),
    onSuccess: () => {
      toast.success('Stock adjustment posted to the ledger.');
      void queryClient.invalidateQueries({ queryKey: ['stock'] });
      void queryClient.invalidateQueries({ queryKey: ['movements'] });
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      void queryClient.invalidateQueries({ queryKey: ['medicines'] });
      form.reset();
      onClose();
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      (Object.keys(fieldErrors) as Array<keyof AdjustmentFormValues>).forEach((key) => {
        if (key in adjustmentSchema.shape) {
          form.setError(key, { message: fieldErrors[String(key)] });
        }
      });
      toast.error(extractErrorMessage(error));
    },
  });

  const submit = form.handleSubmit((values) => {
    mutation.mutate({
      medicineId: values.medicineId,
      batchId: values.batchId,
      quantityDelta: values.quantityDelta,
      reason: values.reason,
      notes: values.notes?.trim() || undefined,
    });
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Adjust stock"
      description="Posts a signed correction to the movement ledger. Negative quantities write stock off."
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button type="submit" form="adjust-form" className="btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Posting…' : 'Post adjustment'}
          </button>
        </>
      }
    >
      <form id="adjust-form" className="space-y-4" onSubmit={submit} noValidate>
        <FormSelect
          label="Medicine"
          required
          options={[
            { value: 0, label: 'Select a medicine' },
            ...rows.map((row) => ({
              value: row.medicineId,
              label: `${row.medicineName} · ${stockQuantity(row)} on hand`,
            })),
          ]}
          error={form.formState.errors.medicineId?.message}
          {...form.register('medicineId', {
            valueAsNumber: true,
            onChange: () => form.setValue('batchId', undefined),
          })}
        />

        <FormSelect
          label="Batch"
          hint="Leave blank to post against the medicine rather than a specific batch."
          disabled={!selectedRow}
          options={[
            { value: '', label: selectedRow ? 'No specific batch' : 'Choose a medicine first' },
            ...batches.map((batch) => ({
              value: batch.id,
              label: `${batch.batchNumber ?? `Batch ${batch.id}`} · ${formatDate(batch.expiryDate)} · ${
                batch.quantity ?? 0
              } on hand`,
            })),
          ]}
          error={form.formState.errors.batchId?.message}
          {...form.register('batchId', {
            setValueAs: (value: unknown) => {
              if (value === '' || value === null || value === undefined) return undefined;
              const parsed = Number(value);
              return Number.isFinite(parsed) ? parsed : undefined;
            },
          })}
        />

        <FormInput
          label="Quantity delta"
          type="number"
          step={1}
          required
          hint="Positive adds stock, negative removes it."
          error={form.formState.errors.quantityDelta?.message}
          {...form.register('quantityDelta', { valueAsNumber: true })}
        />

        <FormSelect
          label="Reason"
          required
          options={ADJUSTMENT_REASONS.map((reason) => ({
            value: reason,
            label: reason
              .toLowerCase()
              .split('_')
              .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
              .join(' '),
          }))}
          error={form.formState.errors.reason?.message}
          {...form.register('reason')}
        />

        <FormTextarea
          label="Notes"
          rows={3}
          maxLength={500}
          placeholder="Optional context for the audit trail."
          error={form.formState.errors.notes?.message}
          {...form.register('notes')}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Stock batch drilldown                                              */
/* ------------------------------------------------------------------ */

function StockBatchesModal({ row, onClose }: { row: StockRow | null; onClose: () => void }) {
  const batches = row?.batches ?? [];

  const columns: DataTableColumn<StockBatchRow>[] = [
    {
      key: 'batchNumber',
      header: 'Batch',
      render: (batch) => <span className="font-medium text-slate-900">{batch.batchNumber || '—'}</span>,
    },
    { key: 'expiryDate', header: 'Expiry', render: (batch) => <ExpiryChip value={batch.expiryDate} /> },
    {
      key: 'quantity',
      header: 'On hand',
      className: 'text-right tabular-nums',
      render: (batch) => (batch.quantity ?? 0).toLocaleString(),
    },
    {
      key: 'sellingPrice',
      header: 'Selling price',
      className: 'text-right tabular-nums',
      render: (batch) => formatCurrency(batch.sellingPrice),
    },
    {
      key: 'value',
      header: 'Value',
      className: 'text-right tabular-nums',
      render: (batch) => formatCurrency((batch.quantity ?? 0) * (batch.sellingPrice ?? 0)),
    },
  ];

  return (
    <Modal
      open={row !== null}
      onClose={onClose}
      title={row ? `Batches · ${row.medicineName}` : 'Batches'}
      description="Each batch carries its own expiry and cost basis."
      size="lg"
    >
      <DataTable
        columns={columns}
        data={batches}
        rowKey={(batch) => batch.id}
        emptyMessage="No batches on hand"
        emptyDescription="This medicine has no remaining stock batches at the branch."
      />
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 20;

export default function InventoryPage() {
  const { currentBranchId, setCurrentBranchId } = useAuth();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 250);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [batchesRow, setBatchesRow] = useState<StockRow | null>(null);

  const [movementType, setMovementType] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [movementPage, setMovementPage] = useState(0);
  const [movementSize, setMovementSize] = useState(PAGE_SIZE);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'accessible'],
    queryFn: () => listAccessibleBranches(),
    staleTime: 5 * 60_000,
  });
  const branches = branchesQuery.data ?? [];

  const stockQuery = useQuery({
    queryKey: ['stock', currentBranchId],
    queryFn: () => getStockRows(currentBranchId as number),
    enabled: currentBranchId !== null,
  });

  const stockRows = useMemo(() => stockQuery.data ?? [], [stockQuery.data]);

  const filteredStock = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase();
    if (!term) return stockRows;
    return stockRows.filter((row) =>
      [row.medicineName, row.genericName, row.form, row.strength]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [stockRows, debouncedSearch]);

  const summary = useMemo(() => {
    let lowStock = 0;
    let expiring = 0;
    let value = 0;

    stockRows.forEach((row) => {
      const state = statusOf(row);
      if (state.tone === 'red' || state.tone === 'amber') lowStock += 1;
      value += stockValue(row);
      (row.batches ?? []).forEach((batch) => {
        if ((batch.quantity ?? 0) > 0 && isExpiringSoon(batch.expiryDate)) expiring += 1;
      });
    });

    return {
      skus: stockRows.length,
      lowStock,
      expiring,
      value,
    };
  }, [stockRows]);

  const movementsQuery = useQuery({
    queryKey: [
      'movements',
      { branchId: currentBranchId, type: movementType, fromDate, toDate, page: movementPage, size: movementSize },
    ],
    queryFn: () =>
      listMovements({
        branchId: currentBranchId ?? undefined,
        type: movementType || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        page: movementPage,
        size: movementSize,
        sort: 'createdAt,desc',
      }),
    enabled: currentBranchId !== null,
    placeholderData: (previous) => previous,
  });

  const stockColumns: DataTableColumn<StockRow>[] = [
    {
      key: 'medicineName',
      header: 'Medicine',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{row.medicineName}</p>
          <p className="truncate text-xs text-slate-500">
            {[row.genericName, row.form, row.strength].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
      ),
    },
    {
      key: 'batches',
      header: 'Batches',
      className: 'text-right tabular-nums',
      render: (row) => (row.batches?.length ?? 0).toLocaleString(),
    },
    {
      key: 'totalQuantity',
      header: 'Total qty',
      className: 'text-right tabular-nums',
      render: (row) => stockQuantity(row).toLocaleString(),
    },
    {
      key: 'value',
      header: 'Value at selling price',
      className: 'text-right tabular-nums',
      render: (row) => formatCurrency(stockValue(row)),
    },
    {
      key: 'expiring',
      header: 'Expiring',
      className: 'text-right tabular-nums',
      render: (row) => {
        const count = (row.batches ?? []).filter(
          (batch) => (batch.quantity ?? 0) > 0 && isExpiringSoon(batch.expiryDate),
        ).length;
        return count > 0 ? (
          <span className="font-medium text-red-600">{count}</span>
        ) : (
          <span className="text-slate-400">0</span>
        );
      },
    },
    { key: 'status', header: 'Status', render: (row) => <StatusPill row={row} /> },
  ];

  const movementColumns: DataTableColumn<MovementRow>[] = [
    {
      key: 'createdAt',
      header: 'When',
      render: (row) => (
        <span className="whitespace-nowrap text-xs text-slate-600">
          {formatDateTime(row.createdAt ?? row.updatedAt)}
        </span>
      ),
    },
    {
      key: 'medicineName',
      header: 'Medicine',
      render: (row) => <span className="font-medium text-slate-900">{row.medicineName || '—'}</span>,
    },
    {
      key: 'type',
      header: 'Type',
      render: (row) => (
        <span className="text-xs font-medium uppercase tracking-wide text-slate-600">
          {row.type.replace(/_/g, ' ')}
        </span>
      ),
    },
    {
      key: 'reference',
      header: 'Reference',
      render: (row) => row.reference || <span className="text-slate-400">—</span>,
    },
    {
      key: 'quantity',
      header: 'Qty',
      className: 'text-right tabular-nums',
      render: (row) => (
        <span
          className={
            row.quantity > 0
              ? 'font-semibold text-emerald-600'
              : row.quantity < 0
                ? 'font-semibold text-red-600'
                : 'text-slate-500'
          }
        >
          {row.quantity > 0 ? `+${row.quantity}` : row.quantity}
        </span>
      ),
    },
    {
      key: 'balanceAfter',
      header: 'Balance',
      className: 'text-right tabular-nums',
      render: (row) =>
        row.balanceAfter === null || row.balanceAfter === undefined
          ? '—'
          : row.balanceAfter.toLocaleString(),
    },
    {
      key: 'performedBy',
      header: 'By',
      render: (row) => row.performedBy || <span className="text-slate-400">—</span>,
    },
  ];

  const resetMovementFilters = () => {
    setMovementType('');
    setFromDate('');
    setToDate('');
    setMovementPage(0);
  };

  const branchSelector =
    branches.length > 1 ? (
      <select
        aria-label="Active branch"
        className="select-field h-9 w-56 text-sm"
        value={currentBranchId ?? ''}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next) && next > 0) setCurrentBranchId(next);
        }}
      >
        {currentBranchId === null ? (
          <option value="" disabled>
            Select branch…
          </option>
        ) : null}
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name} · {branch.code}
          </option>
        ))}
      </select>
    ) : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Stock on hand, valuation and the full movement ledger for the active branch."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {branchSelector}
            <ProtectedAction permission="INVENTORY_APPROVE">
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => setAdjustOpen(true)}
                disabled={stockRows.length === 0}
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                Adjust stock
              </button>
            </ProtectedAction>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <DashboardCard
          title="SKUs on hand"
          value={summary.skus}
          hint={currentBranchId === null ? 'Select a branch' : 'Distinct medicines with stock records'}
          icon={Package}
          tone="info"
          loading={stockQuery.isLoading}
        />
        <DashboardCard
          title="Low stock"
          value={summary.lowStock}
          hint="At or below reorder level"
          icon={AlertTriangle}
          tone={summary.lowStock > 0 ? 'warning' : 'success'}
          loading={stockQuery.isLoading}
        />
        <DashboardCard
          title="Expiring batches"
          value={summary.expiring}
          hint={`Within ${EXPIRY_WINDOW_DAYS} days`}
          icon={CalendarClock}
          tone={summary.expiring > 0 ? 'danger' : 'success'}
          loading={stockQuery.isLoading}
        />
        <DashboardCard
          title="Stock value"
          value={formatCurrency(summary.value)}
          hint="At selling price"
          icon={Wallet}
          loading={stockQuery.isLoading}
        />
      </div>

      {currentBranchId === null ? (
        <div className="rounded-lg border border-slate-200 bg-white">
          <EmptyState
            title="Choose a branch"
            description="Inventory is branch-scoped. Select the branch you are working in from the header."
          />
        </div>
      ) : stockQuery.isError ? (
        <div className="rounded-lg border border-slate-200 bg-white">
          <ErrorState
            message={extractErrorMessage(stockQuery.error)}
            onRetry={() => void stockQuery.refetch()}
          />
        </div>
      ) : (
        <section className="space-y-4" aria-label="Stock overview">
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end">
            <SearchBar
              value={search}
              onChange={setSearch}
              placeholder="Search stock by medicine, generic, form or strength…"
            />
          </div>

          {stockQuery.isLoading ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6">
              <LoadingState label="Loading stock…" rows={6} />
            </div>
          ) : (
            <DataTable
              columns={stockColumns}
              data={filteredStock}
              rowKey={(row) => row.medicineId}
              emptyMessage="No stock records"
              emptyDescription={
                search
                  ? 'No medicine matches that search.'
                  : 'Receive stock through a purchase order to populate the ledger.'
              }
              actions={(row) => (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => setBatchesRow(row)}
                  disabled={(row.batches?.length ?? 0) === 0}
                >
                  <PackageSearch className="h-3.5 w-3.5" aria-hidden="true" />
                  Batches
                </button>
              )}
            />
          )}
        </section>
      )}

      <section className="space-y-4" aria-label="Movement ledger">
        <div className="flex items-center gap-2">
          <ArrowDownToLine className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">Movement ledger</h2>
          <ArrowUpFromLine className="h-4 w-4 text-red-600" aria-hidden="true" />
          <span className="text-xs text-slate-500">Inbound green · outbound red</span>
        </div>

        <FilterPanel onReset={resetMovementFilters} collapsible>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FormSelect
              label="Movement type"
              value={movementType}
              onChange={(event) => {
                setMovementType(event.target.value);
                setMovementPage(0);
              }}
              options={[
                { value: '', label: 'All types' },
                ...MOVEMENT_TYPES.map((type) => ({
                  value: type,
                  label: type
                    .toLowerCase()
                    .split('_')
                    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
                    .join(' '),
                })),
              ]}
            />
            <DatePicker
              label="From"
              value={fromDate}
              onChange={(event) => {
                setFromDate(event.target.value);
                setMovementPage(0);
              }}
            />
            <DatePicker
              label="To"
              value={toDate}
              onChange={(event) => {
                setToDate(event.target.value);
                setMovementPage(0);
              }}
            />
            <div className="flex items-end text-xs text-slate-500">
              {movementsQuery.data
                ? `${movementsQuery.data.totalElements.toLocaleString()} entries`
                : '—'}
            </div>
          </div>
        </FilterPanel>

        <DataTable
          columns={movementColumns}
          data={movementsQuery.data?.content ?? []}
          rowKey={(row) => row.id}
          loading={movementsQuery.isLoading}
          error={movementsQuery.isError ? extractErrorMessage(movementsQuery.error) : null}
          onRetry={() => void movementsQuery.refetch()}
          dense
          emptyMessage="No movements in this range"
          emptyDescription="Dispenses, receipts, transfers and adjustments all land here."
        />

        {movementsQuery.data ? (
          <Pagination
            page={movementPage}
            size={movementSize}
            totalElements={movementsQuery.data.totalElements}
            totalPages={movementsQuery.data.totalPages}
            onPageChange={setMovementPage}
            onSizeChange={(size) => {
              setMovementSize(size);
              setMovementPage(0);
            }}
          />
        ) : null}
      </section>

      <AdjustStockModal
        open={adjustOpen}
        rows={stockRows}
        branchId={currentBranchId}
        onClose={() => setAdjustOpen(false)}
      />
      <StockBatchesModal row={batchesRow} onClose={() => setBatchesRow(null)} />
    </div>
  );
}
