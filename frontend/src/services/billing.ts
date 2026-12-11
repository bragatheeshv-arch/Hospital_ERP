import { API_V1, get, patch, post } from '@/api/client';
import type {
  BranchFinancialSummaryDto,
  DailyCollectionDto,
  DailyCollectionParams,
  FinancialSummaryParams,
  InvoiceCancelRequest,
  InvoiceDiscountRequest,
  InvoiceDto,
  InvoiceListParams,
  InvoiceRequest,
  OrganizationFinancialSummaryDto,
  OutstandingParams,
  OutstandingSummaryDto,
  PageResponse,
  PaymentDto,
  PaymentListParams,
  PaymentRequest,
  ReceiptDto,
  RefundDto,
  RefundRequest,
} from '@/types/domain';

const BILLING = `${API_V1}/billing`;
const INVOICES = `${BILLING}/invoices`;
const PAYMENTS = `${BILLING}/payments`;
const REFUNDS = `${BILLING}/refunds`;
const REPORTS = `${BILLING}/reports`;

/**
 * NOTE: the billing module has DTOs + services but no controller yet
 * (docs/api-documentation.md §3.15/§7). Paths follow the service signatures
 * (InvoiceService / PaymentService / FinanceReportService); payloads mirror
 * BillingDtos exactly. Re-verify paths when the controller lands.
 */

/** `/api/v1/billing/invoices`. */
export function listInvoices(params: InvoiceListParams = {}): Promise<PageResponse<InvoiceDto>> {
  return get<PageResponse<InvoiceDto>>(INVOICES, { params });
}

export function getInvoice(id: number): Promise<InvoiceDto> {
  return get<InvoiceDto>(`${INVOICES}/${id}`);
}

export function createInvoice(body: InvoiceRequest): Promise<InvoiceDto> {
  return post<InvoiceDto>(INVOICES, body);
}

export function cancelInvoice(id: number, body: InvoiceCancelRequest): Promise<InvoiceDto> {
  return post<InvoiceDto>(`${INVOICES}/${id}/cancel`, body);
}

export function applyDiscount(id: number, body: InvoiceDiscountRequest): Promise<InvoiceDto> {
  return patch<InvoiceDto>(`${INVOICES}/${id}/discount`, body);
}

/** `/api/v1/billing/payments`. */
export function recordPayment(body: PaymentRequest): Promise<PaymentDto> {
  return post<PaymentDto>(PAYMENTS, body);
}

export function listPayments(params: PaymentListParams = {}): Promise<PageResponse<PaymentDto>> {
  return get<PageResponse<PaymentDto>>(PAYMENTS, { params });
}

export function getReceipt(paymentId: number): Promise<ReceiptDto> {
  return get<ReceiptDto>(`${PAYMENTS}/${paymentId}/receipt`);
}

/**
 * Refunds are created against the invoice (`PaymentService.refund` takes a
 * `CreateRefundRequest` body — `invoiceId` + optional `paymentId`), not
 * against a payment path segment.
 */
export function createRefund(body: RefundRequest): Promise<RefundDto> {
  return post<RefundDto>(REFUNDS, body);
}

/** `/api/v1/billing/reports` — FinanceReportService aggregates. */
export function dailyCollection(params: DailyCollectionParams): Promise<DailyCollectionDto> {
  return get<DailyCollectionDto>(`${REPORTS}/daily-collection`, { params });
}

export function outstanding(params: OutstandingParams): Promise<OutstandingSummaryDto> {
  return get<OutstandingSummaryDto>(`${REPORTS}/outstanding`, { params });
}

export function branchSummary(
  params: FinancialSummaryParams,
): Promise<BranchFinancialSummaryDto> {
  return get<BranchFinancialSummaryDto>(`${REPORTS}/branch-summary`, { params });
}

export function organizationSummary(
  params: FinancialSummaryParams = {},
): Promise<OrganizationFinancialSummaryDto> {
  return get<OrganizationFinancialSummaryDto>(`${REPORTS}/organization-summary`, { params });
}

export const billingApi = {
  listInvoices,
  getInvoice,
  createInvoice,
  cancelInvoice,
  applyDiscount,
  recordPayment,
  listPayments,
  getReceipt,
  createRefund,
  dailyCollection,
  outstanding,
  branchSummary,
  organizationSummary,
};
