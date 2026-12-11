import { useEffect, useMemo, useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  Controller,
  useFieldArray,
  useForm,
  useWatch,
  type FieldPath,
  type FieldValues,
  type UseFormSetError,
} from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Ban,
  BadgeDollarSign,
  CreditCard,
  Eye,
  FileText,
  Plus,
  Receipt as ReceiptIcon,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';
import { DashboardCard } from '../../components/DashboardCard';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { SearchBar } from '../../components/SearchBar';
import { Pagination } from '../../components/Pagination';
import { Modal } from '../../components/Modal';
import { FormInput } from '../../components/FormInput';
import { FormSelect } from '../../components/FormSelect';
import { FormTextarea } from '../../components/FormTextarea';
import { DatePicker } from '../../components/DatePicker';
import { StatusBadge } from '../../components/StatusBadge';
import { LoadingState } from '../../components/LoadingState';
import { FilterPanel } from '../../components/FilterPanel';
import { PageHeader } from '../../components/PageHeader';
import { ProtectedAction } from '../../components/ProtectedAction';
import {
  applyInvoiceDiscount,
  cancelInvoice,
  createInvoice,
  getBranchSummary,
  getInvoice,
  listInvoices,
  listPayments,
  recordPayment,
  searchPatients,
} from './api';
import {
  canRecordPayment,
  centsToDecimal,
  centsToInput,
  INVOICE_STATUS_OPTIONS,
  ITEM_TYPE_OPTIONS,
  invoicePatientLabel,
  isCancellable,
  isMoneyInput,
  PAYMENT_METHOD_OPTIONS,
  toCents,
  type Invoice,
  type InvoiceItemType,
} from './types';

/* ------------------------------------------------------------------ */
/* Shared form helpers                                                 */
/* ------------------------------------------------------------------ */

type InvoiceFormValues = {
  patientId: string;
  items: Array<{
    itemType: InvoiceItemType;
    description: string;
    referenceId: string;
    quantity: string;
    unitPrice: string;
  }>;
  discountAmount: string;
  taxRate: string;
  dueAt: string;
  notes: string;
};

function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
): void {
  for (const [path, message] of Object.entries(extractFieldErrors(error))) {
    setError(path as FieldPath<T>, { type: 'server', message });
  }
}

/* ------------------------------------------------------------------ */
/* New invoice                                                         */
/* ------------------------------------------------------------------ */

const itemSchema = z.object({
  itemType: z.enum(['CONSULTATION', 'LABORATORY', 'PHARMACY', 'PROCEDURE', 'OTHER']),
  description: z
    .string()
    .trim()
    .min(2, 'Describe the line item')
    .max(250, 'Keep the description under 250 characters'),
  referenceId: z
    .string()
    .refine((value) => value === '' || /^\d+$/.test(value), 'Use a numeric reference id'),
  quantity: z
    .string()
    .regex(/^\d+$/, 'Enter a whole number')
    .refine((value) => Number(value) >= 1 && Number(value) <= 100000, 'Quantity must be 1–100000'),
  unitPrice: z
    .string()
    .refine((value) => value.trim() !== '' && isMoneyInput(value), 'Enter an amount with 2 decimals'),
});

function buildInvoiceSchema(canDiscount: boolean) {
  return z
    .object({
      patientId: z.string().min(1, 'Select a patient'),
      items: z.array(itemSchema).min(1, 'Add at least one line item'),
      discountAmount: z
        .string()
        .refine((value) => value === '' || isMoneyInput(value), 'Enter an amount with 2 decimals'),
      taxRate: z
        .string()
        .refine((value) => value === '' || isMoneyInput(value), 'Enter a percentage')
        .refine((value) => value === '' || Number(value) <= 100, 'Tax cannot exceed 100%'),
      dueAt: z.string(),
      notes: z.string().max(1000, 'Notes are limited to 1000 characters'),
    })
    .superRefine((value, ctx) => {
      const subtotal = value.items.reduce((sum, item) => {
        const cents = toCents(item.unitPrice) * Math.max(0, Number(item.quantity) || 0);
        return sum + cents;
      }, 0);

      if (canDiscount && value.discountAmount !== '') {
        const discount = toCents(value.discountAmount);
        if (discount > subtotal) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['discountAmount'],
            message: 'Discount cannot exceed the subtotal',
          });
        }
      }
    });
}

function InvoiceFormModal({
  branchId,
  canDiscount,
  onClose,
}: {
  branchId: number;
  canDiscount: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [patientSearch, setPatientSearch] = useState('');
  const debouncedPatientSearch = useDebounce(patientSearch, 250);
  const [selectedPatient, setSelectedPatient] = useState<{ id: number; label: string } | null>(null);

  const schema = useMemo(() => buildInvoiceSchema(canDiscount), [canDiscount]);
  const form = useForm<InvoiceFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      patientId: '',
      items: [
        {
          itemType: 'CONSULTATION',
          description: '',
          referenceId: '',
          quantity: '1',
          unitPrice: '',
        },
      ],
      discountAmount: '',
      taxRate: '',
      dueAt: '',
      notes: '',
    },
  });

  const {
    control,
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors },
  } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });

  const items = useWatch({ control, name: 'items' });
  const discountValue = useWatch({ control, name: 'discountAmount' });
  const taxRateValue = useWatch({ control, name: 'taxRate' });
  const patientIdValue = useWatch({ control, name: 'patientId' });

  const subtotalCents = (items ?? []).reduce(
    (sum, item) =>
      sum + toCents(item?.unitPrice) * Math.max(0, Number(item?.quantity) || 0),
    0,
  );
  const discountCents = Math.min(toCents(discountValue), subtotalCents);
  const taxableCents = Math.max(0, subtotalCents - discountCents);
  const taxPercent = Math.min(100, Math.max(0, Number(taxRateValue) || 0));
  const taxCents = Math.round((taxableCents * taxPercent) / 100);
  const totalCents = taxableCents + taxCents;

  const patientsQuery = useQuery({
    queryKey: ['billing', 'patient-options', branchId, debouncedPatientSearch],
    queryFn: () => searchPatients(debouncedPatientSearch, branchId),
    staleTime: 30_000,
  });

  const mutation = useMutation({
    mutationFn: createInvoice,
    onSuccess: (invoice) => {
      toast.success(`Invoice ${invoice.invoiceNumber} created.`);
      void queryClient.invalidateQueries({ queryKey: ['billing'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      onClose();
    },
    onError: (error) => {
      toast.error(extractErrorMessage(error));
      applyServerErrors(error, setError);
    },
  });

  const submit = handleSubmit((values) => {
    mutation.mutate({
      branchId,
      patientId: Number(values.patientId),
      items: values.items.map((item) => ({
        itemType: item.itemType,
        description: item.description.trim(),
        referenceId: item.referenceId ? Number(item.referenceId) : undefined,
        quantity: Number(item.quantity),
        unitPrice: item.unitPrice.trim(),
      })),
      discountAmount: canDiscount && values.discountAmount !== '' ? values.discountAmount : '0',
      taxRate: values.taxRate !== '' ? values.taxRate : '0',
      dueAt: values.dueAt || undefined,
      notes: values.notes.trim() || undefined,
    });
  });

  const selectPatient = (patient: { id: number; fullName: string; patientNumber: string }) => {
    setValue('patientId', String(patient.id), { shouldValidate: true });
    setSelectedPatient({ id: patient.id, label: `${patient.fullName} · ${patient.patientNumber}` });
    setPatientSearch('');
  };

  const patients = patientsQuery.data?.content ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      title="New invoice"
      description="Charges are priced here; the server recomputes the totals on save."
      size="xl"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button type="submit" form="new-invoice-form" className="btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Creating…' : 'Create invoice'}
          </button>
        </>
      }
    >
      <form id="new-invoice-form" className="space-y-5" onSubmit={submit} noValidate>
        <section>
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-slate-700">
              Patient <span className="text-red-600">*</span>
            </span>
            {patientIdValue ? (
              <button
                type="button"
                className="text-xs font-medium text-slate-500 hover:text-slate-700"
                onClick={() => {
                  setValue('patientId', '', { shouldValidate: true });
                  setSelectedPatient(null);
                }}
              >
                Change patient
              </button>
            ) : null}
          </div>

          {patientIdValue && selectedPatient ? (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex items-center gap-2 text-sm text-slate-700">
                <ReceiptIcon className="h-4 w-4 text-slate-400" aria-hidden="true" />
                {selectedPatient.label}
              </div>
              <span className="text-xs text-slate-500">#{selectedPatient.id}</span>
            </div>
          ) : (
            <div className="space-y-2">
              <SearchBar
                value={patientSearch}
                onChange={setPatientSearch}
                placeholder="Search by name, number or phone…"
              />
              <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200">
                {patientsQuery.isPending ? (
                  <div className="p-3">
                    <LoadingState label="Loading patients…" rows={2} />
                  </div>
                ) : patients.length === 0 ? (
                  <p className="px-3 py-4 text-sm text-slate-500">No patients match this search.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {patients.map((patient) => (
                      <li key={patient.id}>
                        <button
                          type="button"
                          onClick={() => selectPatient(patient)}
                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/40"
                        >
                          <span className="text-sm text-slate-700">{patient.fullName}</span>
                          <span className="text-xs text-slate-500">
                            {patient.patientNumber}
                            {patient.phone ? ` · ${patient.phone}` : ''}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {errors.patientId ? (
            <p role="alert" className="mt-1.5 text-xs text-red-600">
              {errors.patientId.message}
            </p>
          ) : null}
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Line items</h3>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() =>
                append({
                  itemType: 'OTHER',
                  description: '',
                  referenceId: '',
                  quantity: '1',
                  unitPrice: '',
                })
              }
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add item
            </button>
          </div>

          <div className="space-y-3">
            {fields.map((field, index) => {
              const lineCents =
                toCents(items?.[index]?.unitPrice) *
                Math.max(0, Number(items?.[index]?.quantity) || 0);

              return (
                <div key={field.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="grid gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <Controller
                        control={control}
                        name={`items.${index}.itemType`}
                        render={({ field: typeField }) => (
                          <FormSelect
                            label="Type"
                            options={ITEM_TYPE_OPTIONS}
                            value={typeField.value}
                            name={typeField.name}
                            onBlur={typeField.onBlur}
                            onChange={(event) => typeField.onChange(event.target.value)}
                            error={errors.items?.[index]?.itemType?.message}
                          />
                        )}
                      />
                    </div>

                    <div className="sm:col-span-5">
                      <FormInput
                        label="Description"
                        placeholder="What is being billed"
                        error={errors.items?.[index]?.description?.message}
                        {...register(`items.${index}.description`)}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <FormInput
                        label="Qty"
                        inputMode="numeric"
                        error={errors.items?.[index]?.quantity?.message}
                        {...register(`items.${index}.quantity`)}
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <FormInput
                        label="Unit price"
                        inputMode="decimal"
                        placeholder="0.00"
                        error={errors.items?.[index]?.unitPrice?.message}
                        {...register(`items.${index}.unitPrice`)}
                      />
                    </div>

                    <div className="sm:col-span-6">
                      <FormInput
                        label="Reference id"
                        inputMode="numeric"
                        placeholder="Optional (consultation, lab request…)"
                        error={errors.items?.[index]?.referenceId?.message}
                        {...register(`items.${index}.referenceId`)}
                      />
                    </div>

                    <div className="flex items-end justify-between gap-2 sm:col-span-6">
                      <p className="pb-2 text-sm text-slate-600">
                        Line total:{' '}
                        <span className="font-medium text-slate-900">
                          {formatCurrency(centsToDecimal(lineCents))}
                        </span>
                      </p>
                      <button
                        type="button"
                        className="btn-ghost btn-sm mb-0.5 text-red-600 hover:bg-red-50"
                        onClick={() => remove(index)}
                        disabled={fields.length === 1}
                        aria-label={`Remove line ${index + 1}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {errors.items?.message ? (
            <p role="alert" className="mt-1.5 text-xs text-red-600">
              {errors.items.message}
            </p>
          ) : null}
        </section>

        <section className="grid gap-3 sm:grid-cols-3">
          {canDiscount ? (
            <FormInput
              label="Discount"
              inputMode="decimal"
              placeholder="0.00"
              error={errors.discountAmount?.message}
              {...register('discountAmount')}
              hint="Requires BILLING_DISCOUNT on save"
            />
          ) : null}
          <FormInput
            label="Tax rate (%)"
            inputMode="decimal"
            placeholder="0"
            error={errors.taxRate?.message}
            {...register('taxRate')}
          />
          <DatePicker
            label="Due date"
            error={errors.dueAt?.message}
            {...register('dueAt')}
          />
        </section>

        <FormTextarea
          label="Notes"
          rows={2}
          error={errors.notes?.message}
          {...register('notes')}
        />

        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Subtotal</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
              {formatCurrency(centsToDecimal(subtotalCents))}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Discount</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
              {formatCurrency(centsToDecimal(discountCents))}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Tax</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
              {formatCurrency(centsToDecimal(taxCents))}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Total</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">
              {formatCurrency(centsToDecimal(totalCents))}
            </dd>
          </div>
        </dl>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Invoice detail                                                      */
/* ------------------------------------------------------------------ */

function InvoiceDetailModal({ invoiceId, onClose }: { invoiceId: number; onClose: () => void }) {
  const invoiceQuery = useQuery({
    queryKey: ['billing', 'invoice', invoiceId],
    queryFn: () => getInvoice(invoiceId),
  });
  const paymentsQuery = useQuery({
    queryKey: ['billing', 'invoice-payments', invoiceId],
    queryFn: () => listPayments({ invoiceId, page: 0, size: 50 }),
  });

  const invoice = invoiceQuery.data;

  return (
    <Modal
      open
      onClose={onClose}
      title={invoice ? `Invoice ${invoice.invoiceNumber}` : 'Invoice'}
      description={invoice ? invoicePatientLabel(invoice) : undefined}
      size="lg"
      footer={
        <button type="button" className="btn-secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      {invoiceQuery.isPending ? (
        <LoadingState label="Loading invoice…" rows={5} />
      ) : invoiceQuery.isError ? (
        <p role="alert" className="text-sm text-red-600">
          {extractErrorMessage(invoiceQuery.error)}
        </p>
      ) : invoice ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">Issued</p>
              <p className="mt-0.5 text-sm text-slate-900">
                {formatDate(invoice.issuedAt ?? invoice.createdAt)}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">Due</p>
              <p className="mt-0.5 text-sm text-slate-900">{formatDate(invoice.dueAt)}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">Status</p>
              <div className="mt-0.5">
                <StatusBadge status={invoice.status} />
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Item</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-right">Unit price</th>
                  <th className="px-3 py-2 text-right">Line total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(invoice.items ?? []).map((item, index) => (
                  <tr key={item.id ?? `${item.description}-${index}`}>
                    <td className="px-3 py-2">
                      <p className="text-slate-900">{item.description}</p>
                      <p className="text-xs text-slate-500">{String(item.itemType).replace(/_/g, ' ')}</p>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{item.quantity}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrency(item.unitPrice)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCurrency(item.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="ml-auto grid max-w-sm grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
            <dt className="text-slate-500">Subtotal</dt>
            <dd className="text-right tabular-nums">{formatCurrency(invoice.subtotal)}</dd>
            <dt className="text-slate-500">Discount</dt>
            <dd className="text-right tabular-nums">{formatCurrency(invoice.discountAmount)}</dd>
            <dt className="text-slate-500">
              Tax{invoice.taxRate !== undefined && invoice.taxRate !== null ? ` (${invoice.taxRate}%)` : ''}
            </dt>
            <dd className="text-right tabular-nums">{formatCurrency(invoice.taxAmount)}</dd>
            <dt className="font-medium text-slate-700">Total</dt>
            <dd className="text-right font-semibold tabular-nums">{formatCurrency(invoice.totalAmount)}</dd>
            <dt className="text-slate-500">Paid</dt>
            <dd className="text-right tabular-nums">{formatCurrency(invoice.amountPaid)}</dd>
            <dt className="text-slate-500">Balance</dt>
            <dd className="text-right font-medium tabular-nums">{formatCurrency(invoice.balanceDue)}</dd>
          </dl>

          {invoice.cancelledReason ? (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              Cancelled: {invoice.cancelledReason}
            </p>
          ) : null}

          <section>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Payments</h3>
            {paymentsQuery.isPending ? (
              <LoadingState label="Loading payments…" rows={2} />
            ) : (paymentsQuery.data?.content.length ?? 0) === 0 ? (
              <p className="text-sm text-slate-500">No payments recorded for this invoice.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {paymentsQuery.data?.content.map((payment) => (
                  <li key={payment.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <div>
                      <p className="text-slate-900">
                        {payment.receiptNumber ?? `Payment #${payment.id}`} · {String(payment.method).replace(/_/g, ' ')}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatDateTime(payment.receivedAt)}
                        {payment.reference ? ` · ${payment.reference}` : ''}
                      </p>
                    </div>
                    <span className="font-medium tabular-nums text-slate-900">
                      {formatCurrency(payment.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Record payment                                                      */
/* ------------------------------------------------------------------ */

const paymentSchema = z.object({
  amount: z
    .string()
    .refine((value) => value.trim() !== '' && isMoneyInput(value), 'Enter an amount with 2 decimals')
    .refine((value) => toCents(value) > 0, 'Amount must be greater than zero'),
  method: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'INSURANCE', 'MOBILE_MONEY', 'CHEQUE', 'OTHER']),
  reference: z.string().max(120, 'Keep the reference under 120 characters'),
  notes: z.string().max(1000, 'Notes are limited to 1000 characters'),
});

type PaymentFormValues = z.infer<typeof paymentSchema>;

function PaymentModal({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const balanceCents = toCents(invoice.balanceDue);

  const form = useForm<PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      amount: centsToInput(balanceCents),
      method: 'CASH',
      reference: '',
      notes: '',
    },
  });
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors },
  } = form;

  const mutation = useMutation({
    mutationFn: recordPayment,
    onSuccess: (payment) => {
      toast.success(`Payment ${payment.receiptNumber ?? ''} recorded.`.trim());
      void queryClient.invalidateQueries({ queryKey: ['billing'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      onClose();
    },
    onError: (error) => {
      toast.error(extractErrorMessage(error));
      applyServerErrors(error, setError);
    },
  });

  const submit = handleSubmit((values) => {
    if (toCents(values.amount) > balanceCents) {
      setError('amount', { type: 'manual', message: 'Payment exceeds the outstanding balance' });
      return;
    }
    mutation.mutate({
      invoiceId: invoice.id,
      amount: values.amount.trim(),
      method: values.method,
      reference: values.reference.trim() || undefined,
      notes: values.notes.trim() || undefined,
    });
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={`Record payment · ${invoice.invoiceNumber}`}
      description={`${invoicePatientLabel(invoice)} · balance ${formatCurrency(invoice.balanceDue)}`}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button type="submit" form="record-payment-form" className="btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Recording…' : 'Record payment'}
          </button>
        </>
      }
    >
      <form id="record-payment-form" className="space-y-3" onSubmit={submit} noValidate>
        <FormInput
          label="Amount"
          inputMode="decimal"
          required
          error={errors.amount?.message}
          {...register('amount')}
          hint={`Balance due ${formatCurrency(invoice.balanceDue)}`}
        />
        <Controller
          control={control}
          name="method"
          render={({ field }) => (
            <FormSelect
              label="Method"
              required
              options={PAYMENT_METHOD_OPTIONS}
              value={field.value}
              name={field.name}
              onBlur={field.onBlur}
              onChange={(event) => field.onChange(event.target.value)}
              error={errors.method?.message}
            />
          )}
        />
        <FormInput
          label="Reference"
          placeholder="Receipt, transfer or card reference"
          error={errors.reference?.message}
          {...register('reference')}
        />
        <FormTextarea
          label="Notes"
          rows={2}
          error={errors.notes?.message}
          {...register('notes')}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Apply discount                                                      */
/* ------------------------------------------------------------------ */

const discountSchema = z.object({
  amount: z
    .string()
    .refine((value) => value.trim() !== '' && isMoneyInput(value), 'Enter an amount with 2 decimals'),
  reason: z.string().trim().min(3, 'Give a reason for the discount').max(500, 'Keep the reason under 500 characters'),
});

type DiscountFormValues = z.infer<typeof discountSchema>;

function DiscountModal({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const subtotalCents = toCents(invoice.subtotal);

  const form = useForm<DiscountFormValues>({
    resolver: zodResolver(discountSchema),
    defaultValues: {
      amount: centsToInput(toCents(invoice.discountAmount)),
      reason: '',
    },
  });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = form;

  const mutation = useMutation({
    mutationFn: (values: DiscountFormValues) =>
      applyInvoiceDiscount(invoice.id, {
        amount: values.amount.trim(),
        reason: values.reason.trim(),
      }),
    onSuccess: () => {
      toast.success(`Discount updated on ${invoice.invoiceNumber}.`);
      void queryClient.invalidateQueries({ queryKey: ['billing'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      onClose();
    },
    onError: (error) => {
      toast.error(extractErrorMessage(error));
      applyServerErrors(error, setError);
    },
  });

  const submit = handleSubmit((values) => {
    if (toCents(values.amount) > subtotalCents) {
      setError('amount', { type: 'manual', message: 'Discount cannot exceed the subtotal' });
      return;
    }
    mutation.mutate(values);
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={`Apply discount · ${invoice.invoiceNumber}`}
      description={`Subtotal ${formatCurrency(invoice.subtotal)} · current discount ${formatCurrency(invoice.discountAmount)}`}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button type="submit" form="discount-form" className="btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Applying…' : 'Apply discount'}
          </button>
        </>
      }
    >
      <form id="discount-form" className="space-y-3" onSubmit={submit} noValidate>
        <FormInput
          label="Discount amount"
          inputMode="decimal"
          required
          error={errors.amount?.message}
          {...register('amount')}
        />
        <FormTextarea
          label="Reason"
          required
          rows={3}
          error={errors.reason?.message}
          {...register('reason')}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Cancel invoice                                                      */
/* ------------------------------------------------------------------ */

const cancelSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason for cancelling').max(500, 'Keep the reason under 500 characters'),
});

type CancelFormValues = z.infer<typeof cancelSchema>;

function CancelInvoiceModal({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const form = useForm<CancelFormValues>({
    resolver: zodResolver(cancelSchema),
    defaultValues: { reason: '' },
  });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = form;

  const mutation = useMutation({
    mutationFn: (values: CancelFormValues) =>
      cancelInvoice(invoice.id, { reason: values.reason.trim() }),
    onSuccess: () => {
      toast.success(`Invoice ${invoice.invoiceNumber} cancelled.`);
      void queryClient.invalidateQueries({ queryKey: ['billing'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      onClose();
    },
    onError: (error) => {
      toast.error(extractErrorMessage(error));
      applyServerErrors(error, setError);
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={`Cancel invoice · ${invoice.invoiceNumber}`}
      description="Only an invoice with no recorded payments can be cancelled."
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Keep invoice
          </button>
          <button
            type="submit"
            form="cancel-invoice-form"
            className="btn-danger"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? 'Cancelling…' : 'Cancel invoice'}
          </button>
        </>
      }
    >
      <form id="cancel-invoice-form" className="space-y-3" onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate>
        <FormTextarea
          label="Reason"
          required
          rows={3}
          error={errors.reason?.message}
          {...register('reason')}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

type InvoiceRowAction =
  | { kind: 'view'; invoice: Invoice }
  | { kind: 'payment'; invoice: Invoice }
  | { kind: 'discount'; invoice: Invoice }
  | { kind: 'cancel'; invoice: Invoice };

export function BillingPage() {
  const { currentBranchId, hasPermission } = useAuth();

  const [searchInput, setSearchInput] = useState('');
  const search = useDebounce(searchInput, 300);
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [createOpen, setCreateOpen] = useState(false);
  const [action, setAction] = useState<InvoiceRowAction | null>(null);

  useEffect(() => {
    setPage(0);
  }, [search, status, from, to, size]);

  const query = useMemo(
    () => ({
      branchId: currentBranchId ?? undefined,
      status: status || undefined,
      from: from || undefined,
      to: to || undefined,
      search: search.trim() || undefined,
      page,
      size,
    }),
    [currentBranchId, status, from, to, search, page, size],
  );

  const invoicesQuery = useQuery({
    queryKey: ['billing', 'invoices', query],
    queryFn: () => listInvoices(query),
    placeholderData: keepPreviousData,
  });

  const summaryQuery = useQuery({
    queryKey: ['billing', 'summary', currentBranchId],
    queryFn: () => {
      if (currentBranchId === null) throw new Error('No branch selected');
      return getBranchSummary({ branchId: currentBranchId });
    },
    enabled: currentBranchId !== null,
    staleTime: 60_000,
  });

  const summary = summaryQuery.data;
  const rows = invoicesQuery.data?.content ?? [];
  const canDiscount = hasPermission('BILLING_DISCOUNT');

  const columns = useMemo<DataTableColumn<Invoice>[]>(
    () => [
      {
        key: 'invoiceNumber',
        header: 'Invoice #',
        render: (invoice) => (
          <span className="font-medium text-slate-900">{invoice.invoiceNumber}</span>
        ),
      },
      {
        key: 'patient',
        header: 'Patient',
        render: (invoice) => (
          <div>
            <p className="text-slate-900">{invoicePatientLabel(invoice)}</p>
            {invoice.patientNumber ? (
              <p className="text-xs text-slate-500">{invoice.patientNumber}</p>
            ) : null}
          </div>
        ),
      },
      {
        key: 'issued',
        header: 'Issued',
        render: (invoice) => formatDate(invoice.issuedAt ?? invoice.createdAt),
      },
      {
        key: 'totalAmount',
        header: 'Total',
        className: 'text-right',
        render: (invoice) => (
          <span className="tabular-nums">{formatCurrency(invoice.totalAmount)}</span>
        ),
      },
      {
        key: 'amountPaid',
        header: 'Paid',
        className: 'text-right',
        render: (invoice) => (
          <span className="tabular-nums text-emerald-700">{formatCurrency(invoice.amountPaid)}</span>
        ),
      },
      {
        key: 'balanceDue',
        header: 'Balance',
        className: 'text-right',
        render: (invoice) => (
          <span className="tabular-nums font-medium">{formatCurrency(invoice.balanceDue)}</span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (invoice) => <StatusBadge status={invoice.status} />,
      },
    ],
    [],
  );

  const resetFilters = () => {
    setSearchInput('');
    setStatus('');
    setFrom('');
    setTo('');
    setPage(0);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing"
        description="Invoices, collections and adjustments for the current branch."
        actions={
          <ProtectedAction permission="BILLING_WRITE">
            <button
              type="button"
              className="btn-primary"
              onClick={() => setCreateOpen(true)}
              disabled={currentBranchId === null}
              title={currentBranchId === null ? 'Select a branch first' : undefined}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New invoice
            </button>
          </ProtectedAction>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <DashboardCard
          title="Invoiced"
          value={summary ? formatCurrency(summary.invoicedTotal) : '—'}
          hint={summary?.branchName ?? (currentBranchId === null ? 'No branch selected' : undefined)}
          icon={FileText}
          tone="info"
          loading={currentBranchId !== null && summaryQuery.isPending}
        />
        <DashboardCard
          title="Collected"
          value={summary ? formatCurrency(summary.collectedTotal) : '—'}
          hint={summary ? `${summary.paymentCount} payments` : undefined}
          icon={Wallet}
          tone="success"
          loading={currentBranchId !== null && summaryQuery.isPending}
        />
        <DashboardCard
          title="Outstanding"
          value={summary ? formatCurrency(summary.outstandingBalance) : '—'}
          hint={summary ? `${summary.invoiceCount} invoices` : undefined}
          icon={BadgeDollarSign}
          tone="warning"
          loading={currentBranchId !== null && summaryQuery.isPending}
        />
        <DashboardCard
          title="Refunded"
          value={summary ? formatCurrency(summary.refundedTotal) : '—'}
          hint={summary?.from && summary.to ? `${formatDate(summary.from)} – ${formatDate(summary.to)}` : undefined}
          icon={ReceiptIcon}
          tone="danger"
          loading={currentBranchId !== null && summaryQuery.isPending}
        />
      </div>

      <FilterPanel onReset={resetFilters}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <SearchBar
              value={searchInput}
              onChange={setSearchInput}
              placeholder="Search invoice number or patient…"
            />
          </div>

          <div>
            <label htmlFor="invoice-status" className="form-label">
              Status
            </label>
            <select
              id="invoice-status"
              className="select-field"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">All statuses</option>
              {INVOICE_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <DatePicker label="From" value={from} onChange={(event) => setFrom(event.target.value)} />
          <DatePicker label="To" value={to} onChange={(event) => setTo(event.target.value)} />
        </div>
      </FilterPanel>

      <div className="space-y-3">
        <DataTable
          columns={columns}
          data={rows}
          rowKey={(invoice) => invoice.id}
          loading={invoicesQuery.isPending}
          error={invoicesQuery.isError ? extractErrorMessage(invoicesQuery.error) : null}
          onRetry={() => void invoicesQuery.refetch()}
          emptyMessage="No invoices match these filters"
          emptyDescription="Adjust the date range, status or search term."
          actions={(invoice) => (
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                className="btn-ghost btn-sm"
                aria-label={`View invoice ${invoice.invoiceNumber}`}
                title="View"
                onClick={() => setAction({ kind: 'view', invoice })}
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
              </button>

              {canRecordPayment(invoice) ? (
                <ProtectedAction permission="BILLING_WRITE">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    aria-label={`Record payment for ${invoice.invoiceNumber}`}
                    title="Record payment"
                    onClick={() => setAction({ kind: 'payment', invoice })}
                  >
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                  </button>
                </ProtectedAction>
              ) : null}

              {invoice.status !== 'CANCELLED' && invoice.status !== 'REFUNDED' ? (
                <ProtectedAction permission="BILLING_DISCOUNT">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    aria-label={`Apply discount to ${invoice.invoiceNumber}`}
                    title="Apply discount"
                    onClick={() => setAction({ kind: 'discount', invoice })}
                  >
                    <BadgeDollarSign className="h-4 w-4" aria-hidden="true" />
                  </button>
                </ProtectedAction>
              ) : null}

              {isCancellable(invoice) ? (
                <ProtectedAction permission="BILLING_WRITE">
                  <button
                    type="button"
                    className="btn-ghost btn-sm text-red-600 hover:bg-red-50"
                    aria-label={`Cancel invoice ${invoice.invoiceNumber}`}
                    title="Cancel invoice"
                    onClick={() => setAction({ kind: 'cancel', invoice })}
                  >
                    <Ban className="h-4 w-4" aria-hidden="true" />
                  </button>
                </ProtectedAction>
              ) : null}
            </div>
          )}
        />

        {(invoicesQuery.data?.totalElements ?? 0) > 0 ? (
          <Pagination
            page={page}
            size={size}
            totalElements={invoicesQuery.data?.totalElements ?? 0}
            totalPages={invoicesQuery.data?.totalPages ?? 1}
            onPageChange={setPage}
            onSizeChange={(nextSize) => {
              setSize(nextSize);
              setPage(0);
            }}
          />
        ) : null}
      </div>

      {createOpen && currentBranchId !== null ? (
        <InvoiceFormModal
          branchId={currentBranchId}
          canDiscount={canDiscount}
          onClose={() => setCreateOpen(false)}
        />
      ) : null}

      {action?.kind === 'view' ? (
        <InvoiceDetailModal invoiceId={action.invoice.id} onClose={() => setAction(null)} />
      ) : null}

      {action?.kind === 'payment' ? (
        <PaymentModal invoice={action.invoice} onClose={() => setAction(null)} />
      ) : null}

      {action?.kind === 'discount' ? (
        <DiscountModal invoice={action.invoice} onClose={() => setAction(null)} />
      ) : null}

      {action?.kind === 'cancel' ? (
        <CancelInvoiceModal invoice={action.invoice} onClose={() => setAction(null)} />
      ) : null}
    </div>
  );
}

export default BillingPage;
