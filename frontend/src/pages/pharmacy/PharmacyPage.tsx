import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  CalendarClock,
  ClipboardList,
  Package,
  PackagePlus,
  Pill,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  PageHeader,
  SearchBar,
  Pagination,
  Modal,
  DataTable,
  StatusBadge,
  LoadingState,
  EmptyState,
  ErrorState,
  FormInput,
  FormSelect,
  DatePicker,
  ProtectedAction,
  type DataTableColumn,
} from '../../components';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDebounce } from '../../hooks/useDebounce';
import { formatCurrency, formatDate, formatDateTime } from '../../utils/format';
import { extractErrorMessage, extractFieldErrors } from '../../utils/errors';
import {
  createBatch,
  createMedicine,
  dispense,
  getDoctorLabel,
  getPatientLabel,
  getStockAlerts,
  listAccessibleBranches,
  listMedicineBatches,
  listMedicines,
  listPendingPrescriptions,
  updateMedicine,
  type DispensePayload,
  type MedicineBatch,
  type MedicinePayload,
  type PendingPrescription,
  type PharmacyMedicine,
  type PrescriptionLine,
  type StockAlertRow,
} from './api';

/* ------------------------------------------------------------------ */
/* Local contracts (data layer in ./api)                               */
/* ------------------------------------------------------------------ */

type TabKey = 'queue' | 'medicines' | 'alerts';

/* ------------------------------------------------------------------ */
/* Small shared helpers                                                */
/* ------------------------------------------------------------------ */

const MEDICINE_FORMS = [
  'TABLET',
  'CAPSULE',
  'SYRUP',
  'SUSPENSION',
  'INJECTION',
  'OINTMENT',
  'CREAM',
  'DROPS',
  'INHALER',
  'SUPPOSITORY',
  'POWDER',
  'OTHER',
] as const;

function blankToUndefined(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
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

function isExpired(value?: string | null): boolean {
  const days = daysUntil(value);
  return days !== null && days < 0;
}

function stockQuantity(medicine: PharmacyMedicine): number {
  return medicine.totalStock ?? medicine.stockOnHand ?? 0;
}

type StockTone = 'green' | 'amber' | 'red';

function stockState(medicine: PharmacyMedicine): { label: string; tone: StockTone } {
  const quantity = stockQuantity(medicine);
  const reorder = medicine.reorderLevel ?? 0;
  if (quantity <= 0) return { label: 'Out of stock', tone: 'red' };
  if (reorder > 0 && quantity <= reorder) return { label: 'Low stock', tone: 'amber' };
  return { label: 'In stock', tone: 'green' };
}

const stockToneClass: Record<StockTone, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
};

function StockPill({ medicine }: { medicine: PharmacyMedicine }) {
  const state = stockState(medicine);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${stockToneClass[state.tone]}`}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
          state.tone === 'green' ? 'bg-emerald-500' : state.tone === 'amber' ? 'bg-amber-500' : 'bg-red-500'
        }`}
        aria-hidden="true"
      />
      {state.label}
    </span>
  );
}

function expiryChip(value?: string | null): ReactNode {
  const days = daysUntil(value);
  const critical = days !== null && days < 60;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium tabular-nums ring-1 ring-inset ${
        critical
          ? 'bg-red-50 text-red-700 ring-red-200'
          : 'bg-slate-50 text-slate-600 ring-slate-200'
      }`}
    >
      <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
      {formatDate(value)}
      {days !== null && days < 0 ? ' · expired' : days !== null && days < 60 ? ` · ${days}d` : ''}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Dispatch payload builders                                          */
/* ------------------------------------------------------------------ */

const medicineSchema = z.object({
  name: z.string().trim().min(1, 'Medicine name is required').max(200),
  genericName: z.string().trim().max(200).optional(),
  brand: z.string().trim().max(200).optional(),
  category: z.string().trim().max(120).optional(),
  form: z.string().min(1, 'Choose a dosage form'),
  strength: z.string().trim().max(60).optional(),
  unitPrice: z
    .number({ invalid_type_error: 'Enter a valid price' })
    .min(0, 'Price cannot be negative'),
  reorderLevel: z
    .number({ invalid_type_error: 'Enter a whole number' })
    .int('Use a whole number')
    .min(0, 'Cannot be negative')
    .optional(),
  active: z.boolean(),
});

type MedicineFormValues = z.infer<typeof medicineSchema>;

const batchSchema = z.object({
  batchNumber: z.string().trim().min(1, 'Batch number is required').max(80),
  quantity: z
    .number({ invalid_type_error: 'Enter a quantity' })
    .int('Use a whole number')
    .positive('Quantity must be greater than zero'),
  unitCost: z.number({ invalid_type_error: 'Enter a unit cost' }).min(0, 'Cannot be negative'),
  sellingPrice: z
    .number({ invalid_type_error: 'Enter a selling price' })
    .min(0, 'Cannot be negative')
    .optional(),
  expiryDate: z.string().min(1, 'Expiry date is required'),
});

type BatchFormValues = z.infer<typeof batchSchema>;

/* ------------------------------------------------------------------ */
/* Medicine create/edit                                               */
/* ------------------------------------------------------------------ */

function medicineDefaults(medicine: PharmacyMedicine | null): MedicineFormValues {
  return {
    name: medicine?.name ?? '',
    genericName: medicine?.genericName ?? '',
    brand: medicine?.brand ?? '',
    category: medicine?.category ?? '',
    form: medicine?.form ?? 'TABLET',
    strength: medicine?.strength ?? '',
    unitPrice: medicine?.unitPrice ?? 0,
    reorderLevel: medicine?.reorderLevel ?? undefined,
    active: medicine?.active ?? true,
  };
}

interface MedicineFormModalProps {
  open: boolean;
  medicine: PharmacyMedicine | null;
  onClose: () => void;
}

function MedicineFormModal({ open, medicine, onClose }: MedicineFormModalProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const form = useForm<MedicineFormValues>({
    resolver: zodResolver(medicineSchema),
    defaultValues: medicineDefaults(medicine),
  });

  const mutation = useMutation({
    mutationFn: (payload: MedicinePayload) =>
      medicine ? updateMedicine(medicine.id, payload) : createMedicine(payload),
    onSuccess: () => {
      toast.success(medicine ? 'Medicine updated.' : 'Medicine added to the catalog.');
      void queryClient.invalidateQueries({ queryKey: ['pharmacy', 'medicines'] });
      void queryClient.invalidateQueries({ queryKey: ['pharmacy', 'alerts'] });
      void queryClient.invalidateQueries({ queryKey: ['stock'] });
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      form.reset(medicineDefaults(medicine));
      onClose();
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      (Object.keys(fieldErrors) as Array<keyof MedicineFormValues>).forEach((key) => {
        if (key in medicineSchema.shape) {
          form.setError(key, { message: fieldErrors[String(key)] });
        }
      });
      toast.error(extractErrorMessage(error));
    },
  });

  const submit = form.handleSubmit((values) => {
    mutation.mutate({
      name: values.name.trim(),
      genericName: blankToUndefined(values.genericName),
      brand: blankToUndefined(values.brand),
      category: blankToUndefined(values.category),
      form: values.form,
      strength: blankToUndefined(values.strength),
      unitPrice: values.unitPrice,
      reorderLevel: values.reorderLevel,
      active: values.active,
    });
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={medicine ? 'Edit medicine' : 'New medicine'}
      description="Catalog details shared by every branch. Stock is tracked per batch."
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button type="submit" form="medicine-form" className="btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : medicine ? 'Save changes' : 'Add medicine'}
          </button>
        </>
      }
    >
      <form id="medicine-form" className="space-y-4" onSubmit={submit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormInput
            label="Medicine name"
            required
            placeholder="e.g. Amoxicillin"
            error={form.formState.errors.name?.message}
            {...form.register('name')}
          />
          <FormInput
            label="Generic name"
            placeholder="e.g. Amoxicillin trihydrate"
            error={form.formState.errors.genericName?.message}
            {...form.register('genericName')}
          />
          <FormInput
            label="Brand"
            placeholder="Manufacturer brand"
            error={form.formState.errors.brand?.message}
            {...form.register('brand')}
          />
          <FormInput
            label="Category"
            placeholder="e.g. Antibiotic"
            error={form.formState.errors.category?.message}
            {...form.register('category')}
          />
          <FormSelect
            label="Dosage form"
            required
            options={MEDICINE_FORMS.map((value) => ({ value, label: value }))}
            error={form.formState.errors.form?.message}
            {...form.register('form')}
          />
          <FormInput
            label="Strength"
            placeholder="e.g. 500 mg"
            error={form.formState.errors.strength?.message}
            {...form.register('strength')}
          />
          <FormInput
            label="Unit price"
            type="number"
            min={0}
            step="0.01"
            required
            error={form.formState.errors.unitPrice?.message}
            {...form.register('unitPrice', { valueAsNumber: true })}
          />
          <FormInput
            label="Reorder level"
            type="number"
            min={0}
            step={1}
            hint="Alert when total stock falls to this quantity."
            error={form.formState.errors.reorderLevel?.message}
            {...form.register('reorderLevel', {
              setValueAs: (value: unknown) => {
                if (value === '' || value === null || value === undefined) return undefined;
                const parsed = Number(value);
                return Number.isFinite(parsed) ? parsed : undefined;
              },
            })}
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="h-4 w-4 accent-blue-600"
            {...form.register('active')}
          />
          Active in the dispensing catalog
        </label>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Batches                                                            */
/* ------------------------------------------------------------------ */

function BatchForm({
  medicineId,
  branchId,
  onDone,
}: {
  medicineId: number;
  branchId: number | null;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const form = useForm<BatchFormValues>({
    resolver: zodResolver(batchSchema),
    defaultValues: {
      batchNumber: '',
      quantity: 1,
      unitCost: 0,
      sellingPrice: undefined,
      expiryDate: '',
    },
  });

  const mutation = useMutation({
    mutationFn: (values: BatchFormValues) =>
      createBatch({
        medicineId,
        branchId: branchId ?? undefined,
        batchNumber: values.batchNumber.trim(),
        quantity: values.quantity,
        unitCost: values.unitCost,
        sellingPrice: values.sellingPrice,
        expiryDate: values.expiryDate,
      }),
    onSuccess: () => {
      toast.success('Batch added.');
      void queryClient.invalidateQueries({ queryKey: ['pharmacy', 'batches', medicineId] });
      void queryClient.invalidateQueries({ queryKey: ['pharmacy', 'medicines'] });
      void queryClient.invalidateQueries({ queryKey: ['stock'] });
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      form.reset({ batchNumber: '', quantity: 1, unitCost: 0, sellingPrice: undefined, expiryDate: '' });
      onDone();
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      (Object.keys(fieldErrors) as Array<keyof BatchFormValues>).forEach((key) => {
        if (key in batchSchema.shape) {
          form.setError(key, { message: fieldErrors[String(key)] });
        }
      });
      toast.error(extractErrorMessage(error));
    },
  });

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
      noValidate
    >
      <FormInput
        label="Batch number"
        required
        placeholder="e.g. BATCH-2026-04"
        error={form.formState.errors.batchNumber?.message}
        {...form.register('batchNumber')}
      />
      <DatePicker
        label="Expiry date"
        required
        error={form.formState.errors.expiryDate?.message}
        {...form.register('expiryDate')}
      />
      <FormInput
        label="Quantity received"
        type="number"
        min={1}
        step={1}
        required
        error={form.formState.errors.quantity?.message}
        {...form.register('quantity', { valueAsNumber: true })}
      />
      <FormInput
        label="Unit cost"
        type="number"
        min={0}
        step="0.01"
        required
        error={form.formState.errors.unitCost?.message}
        {...form.register('unitCost', { valueAsNumber: true })}
      />
      <FormInput
        label="Selling price"
        type="number"
        min={0}
        step="0.01"
        hint="Defaults to the medicine unit price when left blank."
        error={form.formState.errors.sellingPrice?.message}
        {...form.register('sellingPrice', {
          setValueAs: (value: unknown) => {
            if (value === '' || value === null || value === undefined) return undefined;
            const parsed = Number(value);
            return Number.isFinite(parsed) ? parsed : undefined;
          },
        })}
      />
      <div className="flex items-end justify-end">
        <button
          type="submit"
          className="btn-primary"
          disabled={mutation.isPending || branchId === null}
          title={branchId === null ? 'Select a branch before adding stock' : undefined}
        >
          <PackagePlus className="h-4 w-4" aria-hidden="true" />
          {mutation.isPending ? 'Adding…' : 'Add batch'}
        </button>
      </div>
    </form>
  );
}

interface BatchesModalProps {
  medicine: PharmacyMedicine | null;
  branchId: number | null;
  onClose: () => void;
}

function BatchesModal({ medicine, branchId, onClose }: BatchesModalProps) {
  const { hasPermission } = useAuth();
  const canAdd = hasPermission('INVENTORY_WRITE');

  const batchesQuery = useQuery({
    queryKey: ['pharmacy', 'batches', medicine?.id],
    queryFn: () => listMedicineBatches(medicine?.id as number, branchId),
    enabled: medicine !== null,
  });

  const batches = useMemo(() => {
    const rows = batchesQuery.data ?? [];
    return [...rows].sort((left, right) => {
      const leftDays = daysUntil(left.expiryDate) ?? Number.MAX_SAFE_INTEGER;
      const rightDays = daysUntil(right.expiryDate) ?? Number.MAX_SAFE_INTEGER;
      return leftDays - rightDays;
    });
  }, [batchesQuery.data]);

  const columns: DataTableColumn<MedicineBatch>[] = [
    {
      key: 'batchNumber',
      header: 'Batch',
      render: (row) => <span className="font-medium text-slate-900">{row.batchNumber || '—'}</span>,
    },
    { key: 'expiryDate', header: 'Expiry', render: (row) => expiryChip(row.expiryDate) },
    {
      key: 'quantity',
      header: 'On hand',
      className: 'text-right tabular-nums',
      render: (row) => (row.quantity ?? 0).toLocaleString(),
    },
    {
      key: 'unitCost',
      header: 'Unit cost',
      className: 'text-right tabular-nums',
      render: (row) => formatCurrency(row.unitCost),
    },
    {
      key: 'sellingPrice',
      header: 'Selling price',
      className: 'text-right tabular-nums',
      render: (row) => formatCurrency(row.sellingPrice),
    },
  ];

  return (
    <Modal
      open={medicine !== null}
      onClose={onClose}
      title={medicine ? `Batches · ${medicine.name}` : 'Batches'}
      description="Expiry under 60 days is flagged red. Only unexpired stock can be dispensed."
      size="xl"
    >
      {batchesQuery.isLoading ? (
        <LoadingState label="Loading batches…" />
      ) : batchesQuery.isError ? (
        <ErrorState
          message={extractErrorMessage(batchesQuery.error)}
          onRetry={() => void batchesQuery.refetch()}
        />
      ) : (
        <DataTable
          columns={columns}
          data={batches}
          rowKey={(row) => row.id}
          emptyMessage="No batches recorded"
          emptyDescription="Add a batch once stock is received for this medicine."
        />
      )}

      {medicine && canAdd ? (
        <section className="mt-6 border-t border-slate-200 pt-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Add stock batch</h3>
          <BatchForm medicineId={medicine.id} branchId={branchId} onDone={() => undefined} />
        </section>
      ) : null}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Dispensing                                                         */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 20;
const QUEUE_LIMIT = 50;

function MedicineMatcher({
  initialQuery,
  selected,
  onSelect,
}: {
  initialQuery: string;
  selected: PharmacyMedicine | null;
  onSelect: (medicine: PharmacyMedicine | null) => void;
}) {
  const [search, setSearch] = useState(initialQuery);
  const debounced = useDebounce(search, 300);

  const query = useQuery({
    queryKey: ['pharmacy', 'medicines', 'matcher', debounced],
    queryFn: () =>
      listMedicines({ search: debounced.trim() || undefined, active: true, page: 0, size: 8 }),
    enabled: debounced.trim().length >= 2,
    staleTime: 60_000,
  });

  const options = query.data?.content ?? [];

  return (
    <div className="space-y-2">
      <FormInput
        label="Medicine"
        placeholder="Search the catalog…"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        hint={query.isFetching ? 'Searching…' : undefined}
      />
      <FormSelect
        label="Match"
        options={[
          { value: '', label: selected ? `Selected: ${selected.name}` : 'Select a medicine' },
          ...options.map((medicine) => ({
            value: medicine.id,
            label: `${medicine.name}${medicine.strength ? ` · ${medicine.strength}` : ''} (${formatCurrency(
              medicine.sellingPrice ?? medicine.unitPrice,
            )})`,
          })),
        ]}
        value={selected?.id ?? ''}
        onChange={(event) => {
          const nextId = Number(event.target.value);
          onSelect(options.find((medicine) => medicine.id === nextId) ?? null);
        }}
      />
    </div>
  );
}

interface DispenseRowState {
  key: string;
  source: PrescriptionLine;
  medicine: PharmacyMedicine | null;
  batch: MedicineBatch | null;
  quantity: number;
}

function quantityFromLine(line: PrescriptionLine): number {
  const candidate = line.quantity ?? 1;
  return Number.isFinite(candidate) && candidate > 0 ? Math.trunc(candidate) : 1;
}

function DispenseRow({
  index,
  branchId,
  row,
  onMedicineChange,
  onBatchChange,
  onQuantityChange,
  onRemove,
}: {
  index: number;
  branchId: number;
  row: DispenseRowState;
  onMedicineChange: (medicine: PharmacyMedicine | null) => void;
  onBatchChange: (batch: MedicineBatch | null) => void;
  onQuantityChange: (quantity: number) => void;
  onRemove: () => void;
}) {
  const medicineId = row.medicine?.id ?? 0;

  const batchesQuery = useQuery({
    queryKey: ['pharmacy', 'batches', medicineId],
    queryFn: () => listMedicineBatches(medicineId, branchId),
    enabled: medicineId > 0,
  });

  const usableBatches = useMemo(
    () =>
      (batchesQuery.data ?? []).filter(
        (batch) => (batch.quantity ?? 0) > 0 && !isExpired(batch.expiryDate),
      ),
    [batchesQuery.data],
  );

  const unitPrice = row.medicine ? row.medicine.sellingPrice ?? row.medicine.unitPrice : 0;
  const overStock = row.batch !== null && row.quantity > (row.batch.quantity ?? 0);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-900">
            {index + 1}. {row.source.medicineName}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {[row.source.dosage, row.source.frequency, row.source.durationDays ? `${row.source.durationDays} days` : null]
              .filter(Boolean)
              .join(' · ') || 'No dosage instructions'}
          </p>
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="btn-ghost btn-sm text-red-600"
          aria-label={`Remove ${row.source.medicineName}`}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_7rem_8rem]">
        <MedicineMatcher
          initialQuery={row.source.medicineName}
          selected={row.medicine}
          onSelect={onMedicineChange}
        />

        <FormSelect
          label="Batch"
          disabled={medicineId === 0 || batchesQuery.isLoading}
          options={[
            {
              value: '',
              label:
                medicineId === 0
                  ? 'Choose a medicine first'
                  : batchesQuery.isLoading
                    ? 'Loading batches…'
                    : usableBatches.length === 0
                      ? 'No usable batches'
                      : 'Select a batch',
            },
            ...usableBatches.map((batch) => ({
              value: batch.id,
              label: `${batch.batchNumber ?? `Batch ${batch.id}`} · ${formatDate(batch.expiryDate)} · ${
                batch.quantity ?? 0
              } left`,
            })),
          ]}
          value={row.batch?.id ?? ''}
          onChange={(event) => {
            const nextId = Number(event.target.value);
            onBatchChange(usableBatches.find((batch) => batch.id === nextId) ?? null);
          }}
        />

        <FormInput
          label="Quantity"
          type="number"
          min={1}
          step={1}
          value={row.quantity}
          onChange={(event) => onQuantityChange(Number(event.target.value))}
          error={overStock ? 'Exceeds batch stock' : undefined}
        />

        <div className="flex flex-col justify-end pb-1 text-right">
          <span className="text-xs text-slate-500">Line total</span>
          <span className="text-sm font-semibold tabular-nums text-slate-900">
            {formatCurrency(unitPrice * row.quantity)}
          </span>
        </div>
      </div>

      {overStock ? (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs font-medium text-red-600">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Requested {row.quantity} but the selected batch holds {row.batch?.quantity ?? 0}.
        </p>
      ) : null}
    </div>
  );
}

interface DispenseModalProps {
  target: PendingPrescription | null;
  branchId: number;
  patientLabel: string;
  doctorLabel: string;
  onClose: () => void;
}

function DispenseModal({ target, branchId, patientLabel, doctorLabel, onClose }: DispenseModalProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [rows, setRows] = useState<DispenseRowState[]>(() =>
    (target?.items ?? []).map((line, index) => ({
      key: `line-${line.id ?? index}`,
      source: line,
      medicine: null,
      batch: null,
      quantity: quantityFromLine(line),
    })),
  );

  const updateRow = (key: string, patch: Partial<DispenseRowState>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const invalidRows = rows.filter(
    (row) =>
      row.medicine === null ||
      row.batch === null ||
      row.quantity <= 0 ||
      row.quantity > (row.batch.quantity ?? 0),
  );

  const total = rows.reduce((sum, row) => {
    const price = row.medicine ? row.medicine.sellingPrice ?? row.medicine.unitPrice : 0;
    return sum + price * (Number.isFinite(row.quantity) ? row.quantity : 0);
  }, 0);

  const canSubmit = target !== null && rows.length > 0 && invalidRows.length === 0;

  const mutation = useMutation({
    mutationFn: (payload: DispensePayload) => dispense(payload),
    onSuccess: () => {
      toast.success('Dispense recorded and stock decremented.');
      void queryClient.invalidateQueries({ queryKey: ['prescriptions', 'pending-dispense'] });
      void queryClient.invalidateQueries({ queryKey: ['pharmacy', 'medicines'] });
      void queryClient.invalidateQueries({ queryKey: ['stock'] });
      void queryClient.invalidateQueries({ queryKey: ['movements'] });
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      onClose();
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });

  const submit = () => {
    if (!target) return;
    mutation.mutate({
      branchId,
      prescriptionId: target.id,
      patientId: target.patientId,
      items: rows.map((row) => ({
        medicineId: row.medicine?.id ?? 0,
        batchId: row.batch?.id ?? 0,
        quantity: row.quantity,
        dosage: row.source.dosage ?? undefined,
        instructions: row.source.instructions ?? undefined,
      })),
    });
  };

  return (
    <Modal
      open={target !== null}
      onClose={mutation.isPending ? () => undefined : onClose}
      title={target ? `Dispense prescription #${target.id}` : 'Dispense'}
      description={`${patientLabel} · ${doctorLabel} · issued ${formatDateTime(
        target?.issuedAt ?? target?.createdAt,
      )}`}
      size="xl"
      footer={
        <div className="flex w-full flex-col items-end gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-slate-600">
            {rows.length} line{rows.length === 1 ? '' : 's'} ·{' '}
            <span className="font-semibold text-slate-900">{formatCurrency(total)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={mutation.isPending}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={submit}
              disabled={!canSubmit || mutation.isPending}
            >
              {mutation.isPending ? 'Dispensing…' : 'Dispense'}
            </button>
          </div>
        </div>
      }
    >
      {rows.length === 0 ? (
        <EmptyState
          title="This prescription has no medicine lines"
          description="Update the prescription in the consultation record before dispensing."
        />
      ) : (
        <div className="space-y-3">
          {rows.map((row, index) => (
            <DispenseRow
              key={row.key}
              index={index}
              branchId={branchId}
              row={row}
              onMedicineChange={(medicine) =>
                updateRow(row.key, { medicine, batch: null, quantity: row.quantity })
              }
              onBatchChange={(batch) => updateRow(row.key, { batch })}
              onQuantityChange={(quantity) =>
                updateRow(row.key, { quantity: Number.isFinite(quantity) ? quantity : 0 })
              }
              onRemove={() => setRows((current) => current.filter((item) => item.key !== row.key))}
            />
          ))}
        </div>
      )}

      {invalidRows.length > 0 ? (
        <p role="alert" className="mt-4 flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Match every line to a medicine and batch, and keep each quantity within available batch stock.
        </p>
      ) : null}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Queue card                                                         */
/* ------------------------------------------------------------------ */

function QueueCard({
  prescription,
  patientLabel,
  doctorLabel,
  onDispense,
}: {
  prescription: PendingPrescription;
  patientLabel: string;
  doctorLabel: string;
  onDispense: () => void;
}) {
  return (
    <article className="flex h-full flex-col rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{patientLabel}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {prescription.patientNumber ? `${prescription.patientNumber} · ` : ''}
            {doctorLabel}
          </p>
        </div>
        <StatusBadge status="PENDING" label="Awaiting dispense" />
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
        <div>
          <dt className="text-slate-500">Prescription</dt>
          <dd className="mt-0.5 font-medium text-slate-800">#{prescription.id}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Issued</dt>
          <dd className="mt-0.5 font-medium text-slate-800">
            {formatDateTime(prescription.issuedAt ?? prescription.createdAt)}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap gap-1.5">
        {prescription.items.slice(0, 3).map((item, index) => (
          <span
            key={`${item.id ?? index}-${item.medicineName}`}
            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600"
          >
            <Pill className="h-3 w-3" aria-hidden="true" />
            {item.medicineName}
          </span>
        ))}
        {prescription.items.length > 3 ? (
          <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
            +{prescription.items.length - 3} more
          </span>
        ) : null}
      </div>

      <div className="mt-auto flex items-center justify-between gap-3 pt-4">
        <span className="text-xs text-slate-500">
          {prescription.items.length} item{prescription.items.length === 1 ? '' : 's'}
        </span>
        <ProtectedAction permission="PHARMACY_DISPENSE">
          <button type="button" className="btn-primary btn-sm" onClick={onDispense}>
            Dispense
          </button>
        </ProtectedAction>
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

export default function PharmacyPage() {
  const { currentBranchId, setCurrentBranchId } = useAuth();
  const [tab, setTab] = useState<TabKey>('queue');

  const branchesQuery = useQuery({
    queryKey: ['branches', 'accessible'],
    queryFn: () => listAccessibleBranches(),
    staleTime: 5 * 60_000,
  });
  const branches = branchesQuery.data ?? [];

  /* Queue ---------------------------------------------------------- */
  const queueQuery = useQuery({
    queryKey: ['prescriptions', 'pending-dispense', currentBranchId],
    queryFn: () => listPendingPrescriptions(currentBranchId as number),
    enabled: currentBranchId !== null,
  });
  const queue = useMemo(
    () => (queueQuery.data ?? []).slice(0, QUEUE_LIMIT),
    [queueQuery.data],
  );

  const missingPatientIds = useMemo(
    () => [...new Set(queue.filter((row) => !row.patientName).map((row) => row.patientId))],
    [queue],
  );
  const missingDoctorIds = useMemo(
    () =>
      [
        ...new Set(
          queue
            .filter((row) => !row.doctorName && row.doctorId !== null && row.doctorId !== undefined)
            .map((row) => row.doctorId as number),
        ),
      ],
    [queue],
  );

  const patientQueries = useQueries({
    queries: missingPatientIds.map((id) => ({
      queryKey: ['patients', 'label', id],
      queryFn: () => getPatientLabel(id),
      staleTime: 5 * 60_000,
    })),
  });
  const doctorQueries = useQueries({
    queries: missingDoctorIds.map((id) => ({
      queryKey: ['doctors', 'label', id],
      queryFn: () => getDoctorLabel(id),
      staleTime: 5 * 60_000,
    })),
  });

  const patientNames = useMemo(() => {
    const map = new Map<number, string>();
    missingPatientIds.forEach((id, index) => {
      const label = patientQueries[index]?.data?.fullName;
      if (label) map.set(id, label);
    });
    return map;
  }, [missingPatientIds, patientQueries]);

  const doctorNames = useMemo(() => {
    const map = new Map<number, string>();
    missingDoctorIds.forEach((id, index) => {
      const label = doctorQueries[index]?.data?.fullName;
      if (label) map.set(id, label);
    });
    return map;
  }, [missingDoctorIds, doctorQueries]);

  const patientLabel = (row: PendingPrescription): string =>
    row.patientName ?? patientNames.get(row.patientId) ?? `Patient #${row.patientId}`;
  const doctorLabel = (row: PendingPrescription): string =>
    row.doctorName ??
    (row.doctorId ? doctorNames.get(row.doctorId) ?? `Doctor #${row.doctorId}` : 'Unassigned doctor');

  /* Medicines ------------------------------------------------------ */
  const [medicineSearch, setMedicineSearch] = useState('');
  const [medicineCategory, setMedicineCategory] = useState('');
  const [medicinePage, setMedicinePage] = useState(0);
  const [medicineSize, setMedicineSize] = useState(PAGE_SIZE);
  const [medicineModalOpen, setMedicineModalOpen] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState<PharmacyMedicine | null>(null);
  const [batchesMedicine, setBatchesMedicine] = useState<PharmacyMedicine | null>(null);
  const [dispenseTarget, setDispenseTarget] = useState<PendingPrescription | null>(null);

  const debouncedMedicineSearch = useDebounce(medicineSearch, 300);
  const debouncedCategory = useDebounce(medicineCategory, 300);

  const medicinesQuery = useQuery({
    queryKey: [
      'pharmacy',
      'medicines',
      {
        page: medicinePage,
        size: medicineSize,
        search: debouncedMedicineSearch,
        category: debouncedCategory,
      },
    ],
    queryFn: () =>
      listMedicines({
        page: medicinePage,
        size: medicineSize,
        sort: 'name,asc',
        search: debouncedMedicineSearch.trim() || undefined,
        category: debouncedCategory.trim() || undefined,
      }),
    enabled: tab === 'medicines',
    placeholderData: (previous) => previous,
  });

  /* Alerts --------------------------------------------------------- */
  const alertsQuery = useQuery({
    queryKey: ['pharmacy', 'alerts', currentBranchId],
    queryFn: () => getStockAlerts(currentBranchId as number),
    enabled: tab === 'alerts' && currentBranchId !== null,
  });

  const alerts = alertsQuery.data;
  const lowStock = alerts?.lowStock ?? [];
  const expiring = alerts?.expiringBatches ?? [];

  /* Table definitions ---------------------------------------------- */
  const medicineColumns: DataTableColumn<PharmacyMedicine>[] = [
    {
      key: 'name',
      header: 'Medicine',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{row.name}</p>
          <p className="truncate text-xs text-slate-500">{row.brand || row.genericName || '—'}</p>
        </div>
      ),
    },
    {
      key: 'genericName',
      header: 'Generic',
      render: (row) => row.genericName || <span className="text-slate-400">—</span>,
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => row.category || <span className="text-slate-400">—</span>,
    },
    { key: 'form', header: 'Form' },
    {
      key: 'strength',
      header: 'Strength',
      render: (row) => row.strength || <span className="text-slate-400">—</span>,
    },
    {
      key: 'reorderLevel',
      header: 'Reorder',
      className: 'text-right tabular-nums',
      render: (row) => (row.reorderLevel ?? 0).toLocaleString(),
    },
    {
      key: 'totalStock',
      header: 'Stock',
      className: 'text-right tabular-nums',
      render: (row) => stockQuantity(row).toLocaleString(),
    },
    { key: 'status', header: 'Status', render: (row) => <StockPill medicine={row} /> },
  ];

  const lowStockColumns: DataTableColumn<StockAlertRow>[] = [
    {
      key: 'medicineName',
      header: 'Medicine',
      render: (row) => <span className="font-medium text-slate-900">{row.medicineName}</span>,
    },
    {
      key: 'quantity',
      header: 'On hand',
      className: 'text-right tabular-nums',
      render: (row) => (row.quantity ?? 0).toLocaleString(),
    },
    {
      key: 'reorderLevel',
      header: 'Reorder level',
      className: 'text-right tabular-nums',
      render: (row) => (row.reorderLevel ?? 0).toLocaleString(),
    },
    {
      key: 'shortfall',
      header: 'Shortfall',
      className: 'text-right tabular-nums',
      render: (row) =>
        Math.max(0, (row.reorderLevel ?? 0) - (row.quantity ?? 0)).toLocaleString(),
    },
    {
      key: 'severity',
      header: 'Severity',
      render: (row) => (
        <StatusBadge status={row.severity ?? 'LOW_STOCK'} label={row.severity ? undefined : 'Low stock'} />
      ),
    },
  ];

  const expiringColumns: DataTableColumn<StockAlertRow>[] = [
    {
      key: 'medicineName',
      header: 'Medicine',
      render: (row) => <span className="font-medium text-slate-900">{row.medicineName}</span>,
    },
    {
      key: 'batchNumber',
      header: 'Batch',
      render: (row) => row.batchNumber || <span className="text-slate-400">—</span>,
    },
    { key: 'expiryDate', header: 'Expiry', render: (row) => expiryChip(row.expiryDate) },
    {
      key: 'daysToExpiry',
      header: 'Days left',
      className: 'text-right tabular-nums',
      render: (row) => {
        const days = row.daysToExpiry ?? daysUntil(row.expiryDate);
        return days === null ? '—' : days.toLocaleString();
      },
    },
    {
      key: 'quantity',
      header: 'Quantity',
      className: 'text-right tabular-nums',
      render: (row) => (row.quantity ?? 0).toLocaleString(),
    },
    {
      key: 'severity',
      header: 'Severity',
      render: (row) => (
        <StatusBadge
          status={row.severity ?? ((row.daysToExpiry ?? daysUntil(row.expiryDate) ?? 999) < 0 ? 'EXPIRED' : 'EXPIRING')}
          label={row.severity ? undefined : 'Expiring'}
        />
      ),
    },
  ];

  const tabs: Array<{ key: TabKey; label: string; count?: number; icon: typeof Pill }> = [
    { key: 'queue', label: 'Dispensing queue', count: queue.length, icon: ClipboardList },
    { key: 'medicines', label: 'Medicines', count: medicinesQuery.data?.totalElements, icon: Pill },
    {
      key: 'alerts',
      label: 'Stock alerts',
      count: lowStock.length + expiring.length,
      icon: AlertTriangle,
    },
  ];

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
    <div className="space-y-5">
      <PageHeader
        title="Pharmacy"
        description="Dispense prescriptions, maintain the medicine catalog and watch stock risk."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {branchSelector}
            {tab === 'medicines' ? (
              <ProtectedAction permission="PHARMACY_WRITE">
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => {
                    setEditingMedicine(null);
                    setMedicineModalOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New medicine
                </button>
              </ProtectedAction>
            ) : null}
          </div>
        }
      />

      <div
        role="tablist"
        aria-label="Pharmacy sections"
        className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
      >
        {tabs.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          return (
            <button
              key={entry.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(entry.key)}
              className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {entry.label}
              {entry.count !== undefined ? (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {entry.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {tab === 'queue' ? (
        <section className="space-y-4" aria-label="Dispensing queue">
          {currentBranchId === null ? (
            <EmptyState
              title="Choose a branch"
              description="The dispensing queue is branch-scoped. Pick the branch you are working in."
            />
          ) : queueQuery.isLoading ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6">
              <LoadingState label="Loading pending prescriptions…" rows={4} />
            </div>
          ) : queueQuery.isError ? (
            <div className="rounded-lg border border-slate-200 bg-white">
              <ErrorState
                message={extractErrorMessage(queueQuery.error)}
                onRetry={() => void queueQuery.refetch()}
              />
            </div>
          ) : queue.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white">
              <EmptyState
                icon={Package}
                title="Nothing waiting to dispense"
                description="Issued prescriptions appear here as soon as a doctor releases them."
              />
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {queue.map((prescription) => (
                <QueueCard
                  key={prescription.id}
                  prescription={prescription}
                  patientLabel={patientLabel(prescription)}
                  doctorLabel={doctorLabel(prescription)}
                  onDispense={() => setDispenseTarget(prescription)}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {tab === 'medicines' ? (
        <section className="space-y-4" aria-label="Medicine catalog">
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end">
            <SearchBar
              value={medicineSearch}
              onChange={(value) => {
                setMedicineSearch(value);
                setMedicinePage(0);
              }}
              placeholder="Search medicines by name or generic…"
            />
            <div className="w-full sm:w-56">
              <FormInput
                label="Category"
                placeholder="Filter by category"
                value={medicineCategory}
                onChange={(event) => {
                  setMedicineCategory(event.target.value);
                  setMedicinePage(0);
                }}
              />
            </div>
          </div>

          <DataTable
            columns={medicineColumns}
            data={medicinesQuery.data?.content ?? []}
            rowKey={(row) => row.id}
            loading={medicinesQuery.isLoading}
            error={medicinesQuery.isError ? extractErrorMessage(medicinesQuery.error) : null}
            onRetry={() => void medicinesQuery.refetch()}
            emptyMessage="No medicines match"
            emptyDescription="Adjust the search or add the first medicine to the catalog."
            actions={(row) => (
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => setBatchesMedicine(row)}
                >
                  <Package className="h-3.5 w-3.5" aria-hidden="true" />
                  Batches
                </button>
                <ProtectedAction permission="PHARMACY_WRITE">
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => {
                      setEditingMedicine(row);
                      setMedicineModalOpen(true);
                    }}
                  >
                    Edit
                  </button>
                </ProtectedAction>
              </div>
            )}
          />

          {medicinesQuery.data ? (
            <Pagination
              page={medicinePage}
              size={medicineSize}
              totalElements={medicinesQuery.data.totalElements}
              totalPages={medicinesQuery.data.totalPages}
              onPageChange={setMedicinePage}
              onSizeChange={(size) => {
                setMedicineSize(size);
                setMedicinePage(0);
              }}
            />
          ) : null}
        </section>
      ) : null}

      {tab === 'alerts' ? (
        <section className="space-y-6" aria-label="Stock alerts">
          {currentBranchId === null ? (
            <EmptyState
              title="Choose a branch"
              description="Stock alerts are calculated per branch."
            />
          ) : alertsQuery.isLoading ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6">
              <LoadingState label="Checking stock levels…" rows={5} />
            </div>
          ) : alertsQuery.isError ? (
            <div className="rounded-lg border border-slate-200 bg-white">
              <ErrorState
                message={extractErrorMessage(alertsQuery.error)}
                onRetry={() => void alertsQuery.refetch()}
              />
            </div>
          ) : (
            <>
              <div>
                <div className="mb-3 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Low stock · {lowStock.length}
                  </h2>
                </div>
                <DataTable
                  columns={lowStockColumns}
                  data={lowStock}
                  rowKey={(row) => `${row.medicineId ?? row.medicineName}-${row.batchNumber ?? ''}`}
                  emptyMessage="No low-stock medicines"
                  emptyDescription="Every medicine is above its reorder level."
                  dense
                />
              </div>

              <div>
                <div className="mb-3 flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-red-500" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Expiring stock · {expiring.length}
                  </h2>
                </div>
                <DataTable
                  columns={expiringColumns}
                  data={expiring}
                  rowKey={(row) => `${row.medicineId ?? row.medicineName}-${row.batchNumber ?? row.id ?? ''}`}
                  emptyMessage="No expiring batches"
                  emptyDescription="No batch expires inside the alert window."
                  dense
                />
              </div>
            </>
          )}
        </section>
      ) : null}

      {medicineModalOpen ? (
        <MedicineFormModal
          open={medicineModalOpen}
          medicine={editingMedicine}
          onClose={() => {
            setMedicineModalOpen(false);
            setEditingMedicine(null);
          }}
        />
      ) : null}

      {batchesMedicine ? (
        <BatchesModal
          medicine={batchesMedicine}
          branchId={currentBranchId}
          onClose={() => setBatchesMedicine(null)}
        />
      ) : null}

      {dispenseTarget ? (
        <DispenseModal
          key={dispenseTarget.id}
          target={dispenseTarget}
          branchId={currentBranchId ?? dispenseTarget.branchId}
          patientLabel={patientLabel(dispenseTarget)}
          doctorLabel={doctorLabel(dispenseTarget)}
          onClose={() => setDispenseTarget(null)}
        />
      ) : null}
    </div>
  );
}
