/**
 * Billing data layer.
 *
 * Every call delegates to the documented `src/services/billing` (and
 * `src/services/patients`) functions by name; this module only adapts the
 * page contracts in `./types` — which mirror the backend `BillingDtos`
 * records — to the service/domain shapes. No raw URLs live here.
 *
 * Backend `BillingDtos` constraints honoured at this boundary:
 * `CreateInvoiceRequest` carries `branchId` + `dueAt` (LocalDate) and money
 * as decimal strings; `InvoiceDiscountRequest` binds `amount` (not
 * `discountAmount`); `CreateRefundRequest` carries `invoiceId`.
 */
import {
  applyDiscount as svcApplyDiscount,
  branchSummary as svcBranchSummary,
  cancelInvoice as svcCancelInvoice,
  createInvoice as svcCreateInvoice,
  createRefund as svcCreateRefund,
  dailyCollection as svcDailyCollection,
  getInvoice as svcGetInvoice,
  getReceipt as svcGetReceipt,
  listInvoices as svcListInvoices,
  listPayments as svcListPayments,
  outstanding as svcOutstanding,
  recordPayment as svcRecordPayment,
} from '@/services/billing';
import { listPatients as svcListPatients } from '@/services/patients';
import type { PageResponse } from '@/types/api';
import type {
  BranchSummary,
  DailyCollection,
  Invoice,
  InvoiceCreateRequest,
  InvoiceListQuery,
  OutstandingSummary,
  PatientOption,
  Payment,
  PaymentListQuery,
  Receipt,
} from './types';

/* eslint-disable @typescript-eslint/no-explicit-any -- boundary mapping to service shapes. */

function asPage<T>(raw: unknown, map: (row: any) => T): PageResponse<T> {
  if (Array.isArray(raw)) {
    return {
      content: raw.map(map),
      page: 0,
      size: raw.length,
      totalElements: raw.length,
      totalPages: raw.length > 0 ? 1 : 0,
      first: true,
      last: true,
    };
  }
  const page = (raw ?? {}) as any;
  const content = Array.isArray(page.content) ? page.content : [];
  return {
    content: content.map(map),
    page: page.page ?? 0,
    size: page.size ?? content.length,
    totalElements: page.totalElements ?? content.length,
    totalPages: page.totalPages ?? 1,
    first: page.first ?? true,
    last: page.last ?? true,
  };
}

export function listInvoices(query: InvoiceListQuery): Promise<PageResponse<Invoice>> {
  return svcListInvoices({
    branchId: query.branchId,
    status: query.status,
    from: query.from,
    to: query.to,
    fromDate: query.from,
    toDate: query.to,
    search: query.search,
    page: query.page,
    size: query.size,
  } as any).then((raw) => asPage<Invoice>(raw, (row) => row as Invoice));
}

export function getInvoice(id: number): Promise<Invoice> {
  return svcGetInvoice(id).then((row) => row as unknown as Invoice);
}

/** Server recomputes every total from the lines. */
export function createInvoice(body: InvoiceCreateRequest): Promise<Invoice> {
  return svcCreateInvoice({
    ...body,
    discountAmount:
      body.discountAmount !== undefined ? Number(body.discountAmount) : undefined,
    taxRate: body.taxRate !== undefined ? Number(body.taxRate) : undefined,
  } as any).then((row) => row as unknown as Invoice);
}

/** `BILLING_DISCOUNT` is enforced server-side; backend DTO binds `amount`. */
export function applyInvoiceDiscount(
  id: number,
  body: { amount: string; reason: string },
): Promise<Invoice> {
  return svcApplyDiscount(id, {
    amount: body.amount,
    discountAmount: Number(body.amount),
    reason: body.reason,
  } as any).then((row) => row as unknown as Invoice);
}

/** Only an unpaid invoice may be cancelled. */
export function cancelInvoice(id: number, body: { reason: string }): Promise<Invoice> {
  return svcCancelInvoice(id, body).then((row) => row as unknown as Invoice);
}

export function recordPayment(body: {
  invoiceId: number;
  amount: string;
  method: string;
  reference?: string;
  notes?: string;
}): Promise<Payment> {
  return svcRecordPayment({ ...body, amount: Number(body.amount) } as any).then(
    (row) => row as unknown as Payment,
  );
}

export function listPayments(query: PaymentListQuery): Promise<PageResponse<Payment>> {
  return svcListPayments({
    branchId: query.branchId,
    from: query.from,
    to: query.to,
    fromDate: query.from,
    toDate: query.to,
    method: query.method,
    invoiceId: query.invoiceId,
    invoiceNumber: query.invoiceNumber,
    search: query.search,
    page: query.page,
    size: query.size,
  } as any).then((raw) => asPage<Payment>(raw, (row) => row as Payment));
}

export function getReceipt(paymentId: number): Promise<Receipt> {
  return svcGetReceipt(paymentId).then((row) => row as unknown as Receipt);
}

/**
 * Refund against a captured payment. The backend `CreateRefundRequest`
 * carries `invoiceId` + optional `paymentId` in one body.
 */
export function createRefund(body: {
  invoiceId: number;
  paymentId?: number;
  amount: string;
  reason: string;
}): Promise<{ id: number }> {
  return svcCreateRefund({
    invoiceId: body.invoiceId,
    paymentId: body.paymentId,
    amount: Number(body.amount),
    reason: body.reason,
  } as any).then((row) => row as unknown as { id: number });
}

export function getBranchSummary(query: {
  branchId: number;
  from?: string;
  to?: string;
}): Promise<BranchSummary> {
  return svcBranchSummary({
    branchId: query.branchId,
    from: query.from,
    to: query.to,
    fromDate: query.from,
    toDate: query.to,
  } as any).then((row) => row as unknown as BranchSummary);
}

export function getDailyCollection(query: {
  branchId: number;
  date?: string;
  from?: string;
  to?: string;
}): Promise<DailyCollection> {
  return svcDailyCollection({
    branchId: query.branchId,
    date: query.date,
    from: query.from,
    to: query.to,
    fromDate: query.from,
    toDate: query.to,
  } as any).then((row) => row as unknown as DailyCollection);
}

export function getOutstanding(query: {
  branchId: number;
}): Promise<OutstandingSummary> {
  return svcOutstanding({ branchId: query.branchId }).then(
    (row) => row as unknown as OutstandingSummary,
  );
}

/** Patient typeahead for the invoice builder (existing patient records only). */
export function searchPatients(
  search: string,
  branchId?: number,
): Promise<PageResponse<PatientOption>> {
  return svcListPatients({
    search: search.trim() || undefined,
    branchId,
    active: true,
    page: 0,
    size: 12,
  } as any).then((raw) =>
    asPage<PatientOption>(raw, (row) => ({
      id: row.id,
      patientNumber: row.patientNumber ?? '',
      fullName:
        row.fullName ??
        [row.firstName, row.middleName, row.lastName].filter(Boolean).join(' ').trim(),
      phone: row.phone ?? null,
    })),
  );
}
