/**
 * Billing page contracts.
 *
 * These interfaces mirror `com.medicalerp.billing.dto.BillingDtos` — money is
 * always a JSON number backed by `BigDecimal(12,2)` and may also arrive as a
 * decimal string, so every display path accepts `number | string`.
 *
 * `patientName` / `patientNumber` are optional because `InvoiceResponse` and
 * `PaymentResponse` only carry `patientId` today; when the billing controller
 * enriches the row the table uses the name, otherwise it falls back to the id.
 */

export type InvoiceStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'REFUNDED' | 'CANCELLED';

export type InvoiceItemType = 'CONSULTATION' | 'LABORATORY' | 'PHARMACY' | 'PROCEDURE' | 'OTHER';

export type PaymentMethod =
  | 'CASH'
  | 'CARD'
  | 'BANK_TRANSFER'
  | 'INSURANCE'
  | 'MOBILE_MONEY'
  | 'CHEQUE'
  | 'OTHER';

export type Money = number | string;

export interface InvoiceItem {
  id?: number;
  itemType: InvoiceItemType | string;
  description: string;
  referenceId?: number | null;
  quantity: number;
  unitPrice: Money;
  lineTotal?: Money;
}

export interface Invoice {
  id: number;
  invoiceNumber: string;
  organizationId?: number | null;
  branchId: number;
  patientId: number;
  patientName?: string | null;
  patientNumber?: string | null;
  status: InvoiceStatus | string;
  subtotal: Money;
  discountAmount: Money;
  taxRate?: Money;
  taxAmount: Money;
  totalAmount: Money;
  amountPaid: Money;
  balanceDue: Money;
  notes?: string | null;
  issuedAt?: string | null;
  dueAt?: string | null;
  createdAt?: string | null;
  cancelledReason?: string | null;
  items?: InvoiceItem[];
}

export interface Payment {
  id: number;
  receiptNumber?: string | null;
  invoiceId: number;
  invoiceNumber?: string | null;
  branchId?: number | null;
  patientId?: number | null;
  patientName?: string | null;
  amount: Money;
  method: PaymentMethod | string;
  status?: string | null;
  reference?: string | null;
  notes?: string | null;
  receivedBy?: number | string | null;
  receivedByName?: string | null;
  receivedAt?: string | null;
}

export interface Receipt {
  receiptNumber?: string | null;
  invoiceId?: number | null;
  invoiceNumber?: string | null;
  invoiceStatus?: string | null;
  organizationName?: string | null;
  organizationLegalName?: string | null;
  organizationAddress?: string | null;
  branchName?: string | null;
  branchCode?: string | null;
  branchAddress?: string | null;
  branchCity?: string | null;
  branchContactNumber?: string | null;
  branchEmail?: string | null;
  patientId?: number | null;
  patientName?: string | null;
  issuedAt?: string | null;
  dueAt?: string | null;
  items?: Array<{
    itemType?: string | null;
    description: string;
    quantity: number;
    unitPrice: Money;
    lineTotal: Money;
  }>;
  subtotal?: Money;
  discountAmount?: Money;
  taxRate?: Money;
  taxAmount?: Money;
  totalAmount?: Money;
  amountPaid?: Money;
  balanceDue?: Money;
  refundedAmount?: Money;
  paymentAmount?: Money;
  amount?: Money;
  paymentMethod?: PaymentMethod | string;
  method?: PaymentMethod | string;
  paymentReference?: string | null;
  reference?: string | null;
  receivedAt?: string | null;
  paidAt?: string | null;
  receivedByName?: string | null;
  receivedBy?: string | null;
  notes?: string | null;
}

export interface BranchSummary {
  branchId?: number;
  branchCode?: string | null;
  branchName?: string | null;
  from?: string | null;
  to?: string | null;
  invoiceCount: number;
  paymentCount: number;
  invoicedTotal: Money;
  discountTotal: Money;
  taxTotal: Money;
  collectedTotal: Money;
  refundedTotal: Money;
  netCollected: Money;
  outstandingBalance: Money;
}

export interface DailyCollection {
  branchId?: number;
  /** `YYYY-MM-DD` for the single-day query. */
  date?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
  paymentCount: number;
  grossAmount?: Money;
  refundAmount?: Money;
  netAmount?: Money;
  totalCollected?: Money;
  totalRefunded?: Money;
  netCollection?: Money;
  currency?: string | null;
  byMethod?: Array<{ method: PaymentMethod | string; count: number; amount: Money }> | Record<string, Money>;
}

export interface OutstandingRow {
  invoiceId: number;
  invoiceNumber: string;
  patientName?: string | null;
  issueDate?: string | null;
  dueDate?: string | null;
  totalAmount: Money;
  paidAmount?: Money;
  balanceAmount: Money;
  daysOverdue?: number | null;
  status?: string | null;
}

export interface OutstandingSummary {
  branchId?: number;
  asOf?: string | null;
  invoiceCount: number;
  totalOutstanding: Money;
  currency?: string | null;
  /** Present when the controller returns the aging rows with the total. */
  rows?: OutstandingRow[];
}

export interface InvoiceCreateItem {
  itemType: InvoiceItemType;
  description: string;
  referenceId?: number;
  quantity: number;
  /** Decimal string keeps the exact scale the user typed. */
  unitPrice: string;
}

export interface InvoiceCreateRequest {
  branchId: number;
  patientId: number;
  items: InvoiceCreateItem[];
  discountAmount?: string;
  taxRate?: string;
  notes?: string;
  dueAt?: string;
}

export interface InvoiceListQuery {
  branchId?: number;
  status?: string;
  from?: string;
  to?: string;
  search?: string;
  page: number;
  size: number;
}

export interface PaymentListQuery {
  branchId?: number;
  from?: string;
  to?: string;
  method?: string;
  invoiceId?: number;
  invoiceNumber?: string;
  search?: string;
  page: number;
  size: number;
}

export interface PatientOption {
  id: number;
  patientNumber: string;
  fullName: string;
  phone?: string | null;
}

export const INVOICE_STATUS_OPTIONS: Array<{ value: InvoiceStatus; label: string }> = [
  { value: 'UNPAID', label: 'Unpaid' },
  { value: 'PARTIALLY_PAID', label: 'Partially paid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'REFUNDED', label: 'Refunded' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export const ITEM_TYPE_OPTIONS: Array<{ value: InvoiceItemType; label: string }> = [
  { value: 'CONSULTATION', label: 'Consultation' },
  { value: 'LABORATORY', label: 'Laboratory' },
  { value: 'PHARMACY', label: 'Pharmacy' },
  { value: 'PROCEDURE', label: 'Procedure' },
  { value: 'OTHER', label: 'Other' },
];

export const PAYMENT_METHOD_OPTIONS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'INSURANCE', label: 'Insurance' },
  { value: 'MOBILE_MONEY', label: 'Mobile money' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'OTHER', label: 'Other' },
];

const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/;

/** Formatting-only helper. Parses a BigDecimal string into integer cents. */
export function toCents(value: Money | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const text = typeof value === 'number' ? value.toFixed(2) : value.trim();
  if (!MONEY_PATTERN.test(text)) {
    const parsed = Number(text);
    return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
  }
  const [whole, fraction = ''] = text.split('.');
  const sign = whole.startsWith('-') ? -1 : 1;
  const normalizedWhole = Math.abs(Number(whole));
  const cents = Number(fraction.padEnd(2, '0').slice(0, 2));
  return sign * (normalizedWhole * 100 + cents);
}

/** Cents -> `1234.50`, the shape the backend accepts for BigDecimal fields. */
export function centsToDecimal(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0;
  const sign = safe < 0 ? '-' : '';
  const absolute = Math.abs(safe);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}

/** Cents -> `1234.5` (no trailing zeros) for controlled number inputs. */
export function centsToInput(cents: number): string {
  const value = centsToDecimal(cents);
  return value.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
}

export function isMoneyInput(value: string): boolean {
  return value === '' || MONEY_PATTERN.test(value.trim());
}

export function invoicePatientLabel(invoice: Invoice): string {
  return invoice.patientName?.trim() || invoice.patientNumber?.trim() || `Patient #${invoice.patientId}`;
}

export function paymentPatientLabel(payment: Payment): string {
  if (payment.patientName?.trim()) return payment.patientName.trim();
  if (payment.patientId) return `Patient #${payment.patientId}`;
  return '—';
}

export function isCancellable(invoice: Invoice): boolean {
  return (
    invoice.status !== 'CANCELLED' &&
    invoice.status !== 'PAID' &&
    invoice.status !== 'REFUNDED' &&
    toCents(invoice.amountPaid) === 0
  );
}

export function canRecordPayment(invoice: Invoice): boolean {
  return invoice.status !== 'CANCELLED' && toCents(invoice.balanceDue) > 0;
}
