import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Printer, Receipt as ReceiptIcon, RotateCcw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { formatCurrency, formatDateTime } from '@/utils/format';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Pagination } from '../../components/Pagination';
import { Modal } from '../../components/Modal';
import { FormInput } from '../../components/FormInput';
import { FormTextarea } from '../../components/FormTextarea';
import { DatePicker } from '../../components/DatePicker';
import { StatusBadge } from '../../components/StatusBadge';
import { LoadingState } from '../../components/LoadingState';
import { FilterPanel } from '../../components/FilterPanel';
import { PageHeader } from '../../components/PageHeader';
import { ProtectedAction } from '../../components/ProtectedAction';
import { createRefund, getReceipt, listPayments } from './api';
import {
  centsToInput,
  isMoneyInput,
  PAYMENT_METHOD_OPTIONS,
  paymentPatientLabel,
  toCents,
  type Payment,
  type Receipt,
} from './types';

/* ------------------------------------------------------------------ */
/* Receipt                                                             */
/* ------------------------------------------------------------------ */

function paymentAmount(receipt: Receipt): string {
  return String(receipt.paymentAmount ?? receipt.amount ?? '');
}

function paymentMethodLabel(receipt: Receipt): string {
  const method = receipt.paymentMethod ?? receipt.method;
  return method ? String(method).replace(/_/g, ' ') : '—';
}

function ReceiptModal({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const receiptQuery = useQuery({
    queryKey: ['billing', 'receipt', payment.id],
    queryFn: () => getReceipt(payment.id),
  });

  const receipt = receiptQuery.data;

  return (
    <Modal
      open
      onClose={onClose}
      title="Payment receipt"
      description={receipt?.receiptNumber ?? payment.receiptNumber ?? `Payment #${payment.id}`}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => window.print()}
            disabled={!receipt}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print receipt
          </button>
        </>
      }
    >
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #payment-receipt-print, #payment-receipt-print * { visibility: visible; }
          #payment-receipt-print {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            padding: 24px;
            background: #fff;
          }
        }
      `}</style>

      {receiptQuery.isPending ? (
        <LoadingState label="Loading receipt…" rows={6} />
      ) : receiptQuery.isError ? (
        <p role="alert" className="text-sm text-red-600">
          {extractErrorMessage(receiptQuery.error)}
        </p>
      ) : receipt ? (
        <article id="payment-receipt-print" className="mx-auto max-w-xl text-sm text-slate-800">
          <header className="border-b border-slate-300 pb-4 text-center">
            <h2 className="text-lg font-semibold text-slate-900">
              {receipt.organizationName ?? receipt.branchName ?? 'Payment receipt'}
            </h2>
            {receipt.organizationLegalName ? (
              <p className="text-xs text-slate-600">{receipt.organizationLegalName}</p>
            ) : null}
            {receipt.branchName ? (
              <p className="mt-1 text-xs text-slate-600">
                {receipt.branchName}
                {receipt.branchCode ? ` (${receipt.branchCode})` : ''}
              </p>
            ) : null}
            {receipt.branchAddress || receipt.branchCity ? (
              <p className="text-xs text-slate-600">
                {[receipt.branchAddress, receipt.branchCity].filter(Boolean).join(', ')}
              </p>
            ) : null}
            {receipt.branchContactNumber || receipt.branchEmail ? (
              <p className="text-xs text-slate-600">
                {[receipt.branchContactNumber, receipt.branchEmail].filter(Boolean).join(' · ')}
              </p>
            ) : null}
            <p className="mt-3 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
              Payment receipt
            </p>
          </header>

          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
            <div>
              <dt className="text-slate-500">Receipt number</dt>
              <dd className="font-medium text-slate-900">{receipt.receiptNumber ?? '—'}</dd>
            </div>
            <div className="text-right">
              <dt className="text-slate-500">Received</dt>
              <dd className="font-medium text-slate-900">
                {formatDateTime(receipt.receivedAt ?? receipt.paidAt)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Invoice</dt>
              <dd className="font-medium text-slate-900">{receipt.invoiceNumber ?? '—'}</dd>
            </div>
            <div className="text-right">
              <dt className="text-slate-500">Invoice status</dt>
              <dd className="font-medium text-slate-900">
                {receipt.invoiceStatus ? String(receipt.invoiceStatus).replace(/_/g, ' ') : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Patient</dt>
              <dd className="font-medium text-slate-900">
                {receipt.patientName ?? (receipt.patientId ? `Patient #${receipt.patientId}` : '—')}
              </dd>
            </div>
            <div className="text-right">
              <dt className="text-slate-500">Method</dt>
              <dd className="font-medium uppercase text-slate-900">{paymentMethodLabel(receipt)}</dd>
            </div>
            {receipt.paymentReference ?? receipt.reference ? (
              <div className="col-span-2">
                <dt className="text-slate-500">Reference</dt>
                <dd className="font-medium text-slate-900">
                  {receipt.paymentReference ?? receipt.reference}
                </dd>
              </div>
            ) : null}
          </dl>

          {receipt.items && receipt.items.length > 0 ? (
            <table className="mt-4 w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-y border-slate-300 text-slate-500">
                  <th className="py-1.5 font-semibold">Description</th>
                  <th className="py-1.5 text-right font-semibold">Qty</th>
                  <th className="py-1.5 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {receipt.items.map((item, index) => (
                  <tr key={`${item.description}-${index}`} className="border-b border-slate-200">
                    <td className="py-1.5">{item.description}</td>
                    <td className="py-1.5 text-right tabular-nums">{item.quantity}</td>
                    <td className="py-1.5 text-right tabular-nums">
                      {formatCurrency(item.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          <dl className="mt-4 space-y-1.5 border-t border-slate-300 pt-3 text-xs">
            {receipt.subtotal !== undefined ? (
              <div className="flex justify-between">
                <dt className="text-slate-500">Subtotal</dt>
                <dd className="tabular-nums">{formatCurrency(receipt.subtotal)}</dd>
              </div>
            ) : null}
            {receipt.discountAmount !== undefined ? (
              <div className="flex justify-between">
                <dt className="text-slate-500">Discount</dt>
                <dd className="tabular-nums">{formatCurrency(receipt.discountAmount)}</dd>
              </div>
            ) : null}
            {receipt.taxAmount !== undefined ? (
              <div className="flex justify-between">
                <dt className="text-slate-500">Tax</dt>
                <dd className="tabular-nums">{formatCurrency(receipt.taxAmount)}</dd>
              </div>
            ) : null}
            {receipt.totalAmount !== undefined ? (
              <div className="flex justify-between">
                <dt className="text-slate-500">Invoice total</dt>
                <dd className="tabular-nums">{formatCurrency(receipt.totalAmount)}</dd>
              </div>
            ) : null}
            {receipt.amountPaid !== undefined ? (
              <div className="flex justify-between">
                <dt className="text-slate-500">Total paid</dt>
                <dd className="tabular-nums">{formatCurrency(receipt.amountPaid)}</dd>
              </div>
            ) : null}
            {receipt.balanceDue !== undefined ? (
              <div className="flex justify-between">
                <dt className="text-slate-500">Balance due</dt>
                <dd className="tabular-nums">{formatCurrency(receipt.balanceDue)}</dd>
              </div>
            ) : null}
            {receipt.refundedAmount !== undefined && toCents(receipt.refundedAmount) > 0 ? (
              <div className="flex justify-between">
                <dt className="text-slate-500">Refunded</dt>
                <dd className="tabular-nums">{formatCurrency(receipt.refundedAmount)}</dd>
              </div>
            ) : null}
          </dl>

          <div className="mt-4 rounded-md bg-slate-100 px-3 py-2">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Amount received
              </span>
              <span className="text-lg font-semibold tabular-nums text-slate-900">
                {formatCurrency(paymentAmount(receipt))}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Received by {receipt.receivedByName ?? receipt.receivedBy ?? '—'}
            </p>
          </div>

          {receipt.notes ? (
            <p className="mt-3 text-xs text-slate-600">Notes: {receipt.notes}</p>
          ) : null}

          <p className="mt-4 border-t border-slate-200 pt-3 text-center text-[11px] text-slate-500">
            Keep this receipt for your records.
          </p>
        </article>
      ) : null}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Refund                                                              */
/* ------------------------------------------------------------------ */

const refundSchema = z.object({
  amount: z
    .string()
    .refine((value) => value.trim() !== '' && isMoneyInput(value), 'Enter an amount with 2 decimals')
    .refine((value) => toCents(value) > 0, 'Amount must be greater than zero'),
  reason: z.string().trim().min(3, 'Give a reason for the refund').max(500, 'Keep the reason under 500 characters'),
});

type RefundFormValues = z.infer<typeof refundSchema>;

function RefundModal({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const paidCents = toCents(payment.amount);

  const form = useForm<RefundFormValues>({
    resolver: zodResolver(refundSchema),
    defaultValues: {
      amount: centsToInput(paidCents),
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
    mutationFn: (values: RefundFormValues) =>
      createRefund({
        invoiceId: payment.invoiceId,
        paymentId: payment.id,
        amount: values.amount.trim(),
        reason: values.reason.trim(),
      }),
    onSuccess: () => {
      toast.success(`Refund recorded against ${payment.receiptNumber ?? `payment #${payment.id}`}.`);
      void queryClient.invalidateQueries({ queryKey: ['billing'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      onClose();
    },
    onError: (error) => {
      toast.error(extractErrorMessage(error));
      for (const [path, message] of Object.entries(extractFieldErrors(error))) {
        if (path === 'amount' || path === 'reason') {
          setError(path, { type: 'server', message });
        }
      }
    },
  });

  const submit = handleSubmit((values) => {
    if (toCents(values.amount) > paidCents) {
      setError('amount', { type: 'manual', message: 'Refund cannot exceed the amount paid' });
      return;
    }
    mutation.mutate(values);
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Refund payment"
      description={`${payment.receiptNumber ?? `Payment #${payment.id}`} · ${formatCurrency(payment.amount)} received`}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button type="submit" form="refund-form" className="btn-danger" disabled={mutation.isPending}>
            {mutation.isPending ? 'Refunding…' : 'Record refund'}
          </button>
        </>
      }
    >
      <form id="refund-form" className="space-y-3" onSubmit={submit} noValidate>
        <FormInput
          label="Refund amount"
          inputMode="decimal"
          required
          error={errors.amount?.message}
          {...register('amount')}
          hint={`Maximum ${formatCurrency(payment.amount)}`}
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
/* Page                                                                */
/* ------------------------------------------------------------------ */

export function PaymentsPage() {
  const { currentBranchId, hasPermission } = useAuth();

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [method, setMethod] = useState('');
  const [invoiceInput, setInvoiceInput] = useState('');
  const invoiceNumber = useDebounce(invoiceInput.trim(), 300);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);
  const [refundPayment, setRefundPayment] = useState<Payment | null>(null);

  useEffect(() => {
    setPage(0);
  }, [from, to, method, invoiceNumber, size]);

  const query = useMemo(
    () => ({
      branchId: currentBranchId ?? undefined,
      from: from || undefined,
      to: to || undefined,
      method: method || undefined,
      invoiceNumber: invoiceNumber || undefined,
      page,
      size,
    }),
    [currentBranchId, from, to, method, invoiceNumber, page, size],
  );

  const paymentsQuery = useQuery({
    queryKey: ['billing', 'payments', query],
    queryFn: () => listPayments(query),
    placeholderData: keepPreviousData,
  });

  const rows = paymentsQuery.data?.content ?? [];
  const canRefund = hasPermission('BILLING_REFUND');

  const columns = useMemo<DataTableColumn<Payment>[]>(
    () => [
      {
        key: 'receiptNumber',
        header: 'Receipt #',
        render: (payment) => (
          <span className="font-medium text-slate-900">
            {payment.receiptNumber ?? `#${payment.id}`}
          </span>
        ),
      },
      {
        key: 'invoiceNumber',
        header: 'Invoice',
        render: (payment) => payment.invoiceNumber ?? `Invoice #${payment.invoiceId}`,
      },
      {
        key: 'patient',
        header: 'Patient',
        render: (payment) => paymentPatientLabel(payment),
      },
      {
        key: 'amount',
        header: 'Amount',
        className: 'text-right',
        render: (payment) => (
          <span className="font-medium tabular-nums text-slate-900">
            {formatCurrency(payment.amount)}
          </span>
        ),
      },
      {
        key: 'method',
        header: 'Method',
        render: (payment) => <StatusBadge status={String(payment.method)} />,
      },
      {
        key: 'receivedBy',
        header: 'Received by',
        render: (payment) => payment.receivedByName ?? payment.receivedBy ?? '—',
      },
      {
        key: 'receivedAt',
        header: 'Date',
        render: (payment) => formatDateTime(payment.receivedAt),
      },
    ],
    [],
  );

  const resetFilters = () => {
    setFrom('');
    setTo('');
    setMethod('');
    setInvoiceInput('');
    setPage(0);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments"
        description="Receipts recorded against branch invoices. Refunds post back to the invoice ledger."
      />

      <FilterPanel onReset={resetFilters}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <DatePicker label="From" value={from} onChange={(event) => setFrom(event.target.value)} />
          <DatePicker label="To" value={to} onChange={(event) => setTo(event.target.value)} />

          <div>
            <label htmlFor="payment-method" className="form-label">
              Method
            </label>
            <select
              id="payment-method"
              className="select-field"
              value={method}
              onChange={(event) => setMethod(event.target.value)}
            >
              <option value="">All methods</option>
              {PAYMENT_METHOD_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="payment-invoice" className="form-label">
              Invoice
            </label>
            <input
              id="payment-invoice"
              className="input-field"
              placeholder="Invoice number"
              value={invoiceInput}
              onChange={(event) => setInvoiceInput(event.target.value)}
            />
          </div>
        </div>
      </FilterPanel>

      <div className="space-y-3">
        <DataTable
          columns={columns}
          data={rows}
          rowKey={(payment) => payment.id}
          loading={paymentsQuery.isPending}
          error={paymentsQuery.isError ? extractErrorMessage(paymentsQuery.error) : null}
          onRetry={() => void paymentsQuery.refetch()}
          emptyMessage="No payments match these filters"
          emptyDescription="Adjust the date range, method or invoice number."
          actions={(payment) => (
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                className="btn-ghost btn-sm"
                aria-label={`Open receipt ${payment.receiptNumber ?? payment.id}`}
                title="View receipt"
                onClick={() => setReceiptPayment(payment)}
              >
                <ReceiptIcon className="h-4 w-4" aria-hidden="true" />
              </button>

              {canRefund && payment.status !== 'REFUNDED' ? (
                <ProtectedAction permission="BILLING_REFUND">
                  <button
                    type="button"
                    className="btn-ghost btn-sm text-red-600 hover:bg-red-50"
                    aria-label={`Refund payment ${payment.receiptNumber ?? payment.id}`}
                    title="Refund"
                    onClick={() => setRefundPayment(payment)}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </button>
                </ProtectedAction>
              ) : null}
            </div>
          )}
        />

        {(paymentsQuery.data?.totalElements ?? 0) > 0 ? (
          <Pagination
            page={page}
            size={size}
            totalElements={paymentsQuery.data?.totalElements ?? 0}
            totalPages={paymentsQuery.data?.totalPages ?? 1}
            onPageChange={setPage}
            onSizeChange={(nextSize) => {
              setSize(nextSize);
              setPage(0);
            }}
          />
        ) : null}
      </div>

      {receiptPayment ? (
        <ReceiptModal payment={receiptPayment} onClose={() => setReceiptPayment(null)} />
      ) : null}

      {refundPayment ? (
        <RefundModal payment={refundPayment} onClose={() => setRefundPayment(null)} />
      ) : null}
    </div>
  );
}

export default PaymentsPage;
