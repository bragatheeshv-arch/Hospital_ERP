/**
 * Inventory data layer (stock, suppliers, purchase orders, transfers).
 *
 * Every call delegates to the documented `src/services/inventory` (and
 * `src/services/pharmacy` / `src/services/branches`) functions by name; this
 * module only adapts payloads/results between the service/domain shapes and
 * the page contracts below, which mirror the backend `InventoryDtos` /
 * `PharmacyDtos` records. No raw URLs live here.
 *
 * Backend constraints honoured at this boundary:
 * - `AdjustmentRequest` needs `branchId` + `medicineId` + `quantityDelta` + `reason`.
 * - `PurchaseOrderRequest` needs `branchId`, items bind `quantityOrdered`,
 *   and the expected date is an `expectedAt` instant; responses serialise
 *   `poNumber` / `orderedAt` / `expectedAt` / `totalCost`.
 * - Purchase-order statuses are `DRAFT | SUBMITTED | APPROVED | RECEIVED |
 *   CANCELLED` (no partial-receipt status: a partial receipt stays
 *   `APPROVED`); there is no cancel operation in the backend service.
 * - Transfer list rows carry no items and there is no single-transfer read
 *   in the service layer, so `getTransfer` resolves through the list.
 * - `SupplierService.list()` returns a plain list, not a page.
 */
import {
  adjustStock as svcAdjustStock,
  approvePurchaseOrder as svcApprovePurchaseOrder,
  approveTransfer as svcApproveTransfer,
  createPurchaseOrder as svcCreatePurchaseOrder,
  createSupplier as svcCreateSupplier,
  createTransfer as svcCreateTransfer,
  dispatchTransfer as svcDispatchTransfer,
  getPurchaseOrder as svcGetPurchaseOrder,
  getStock as svcGetStock,
  listMovements as svcListMovements,
  listPurchaseOrders as svcListPurchaseOrders,
  listSuppliers as svcListSuppliers,
  listTransfers as svcListTransfers,
  receivePurchaseOrder as svcReceivePurchaseOrder,
  receiveTransfer as svcReceiveTransfer,
  rejectTransfer as svcRejectTransfer,
  updateSupplier as svcUpdateSupplier,
} from '@/services/inventory';
import { listBatches as svcListBatches, listMedicines as svcListMedicines } from '@/services/pharmacy';
import { branchesApi } from '@/services/branches';
import type { BranchSummaryDto, SupplierDto, SupplierRequest } from '@/types/domain';
import type { PageResponse } from '@/types/api';

/* eslint-disable @typescript-eslint/no-explicit-any -- boundary mapping to service shapes. */

/* ------------------------------------------------------------------ */
/* Page contracts                                                      */
/* ------------------------------------------------------------------ */

/** Supplier row as the page renders it; `code`/`paymentTerms` are page-level extras the backend DTO does not persist. */
export interface SupplierRow extends SupplierDto {
  code?: string | null;
  paymentTerms?: string | null;
}

export interface SupplierPayloadInput extends SupplierRequest {
  code?: string;
  paymentTerms?: string;
}

/** Ledger row as the inventory page renders it. */
export interface MovementRow {
  id: number;
  branchId: number;
  medicineId?: number | null;
  medicineName?: string | null;
  type: string;
  quantity: number;
  balanceAfter?: number | null;
  reference?: string | null;
  performedBy?: string | null;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SupplierOption {
  id: number;
  name: string;
  active: boolean;
}

export interface MedicineOption {
  id: number;
  name: string;
  strength?: string | null;
  form: string;
  unitPrice: number;
}

export interface PurchaseOrderItem {
  id?: number;
  medicineId?: number | null;
  itemName?: string | null;
  quantity: number;
  unitCost: number;
  receivedQuantity?: number | null;
  total?: number | null;
}

export interface PurchaseOrder {
  id: number;
  orderNumber: string;
  branchId: number;
  branchName?: string | null;
  supplierId: number;
  supplierName: string;
  status: string;
  orderDate: string;
  expectedDate?: string | null;
  receivedDate?: string | null;
  totalAmount: number;
  notes?: string | null;
  items: PurchaseOrderItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface PurchaseOrderPayload {
  branchId?: number;
  supplierId: number;
  expectedDate: string;
  notes?: string;
  items: Array<{ medicineId: number; quantity: number; unitCost: number }>;
}

export interface ReceivePayload {
  items: Array<{ itemId: number; receivedQuantity: number }>;
}

export interface TransferItem {
  id?: number;
  medicineId?: number | null;
  itemName?: string | null;
  batchId?: number | null;
  batchNumber?: string | null;
  quantity: number;
  receivedQuantity?: number | null;
}

export interface StockTransfer {
  id: number;
  transferNumber: string;
  fromBranchId: number;
  fromBranchName?: string | null;
  toBranchId: number;
  toBranchName?: string | null;
  status: string;
  requestedAt?: string | null;
  approvedAt?: string | null;
  dispatchedAt?: string | null;
  receivedAt?: string | null;
  notes?: string | null;
  items: TransferItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface TransferPayload {
  fromBranchId: number;
  toBranchId: number;
  notes?: string;
  items: Array<{ medicineId: number; batchId?: number; quantity: number }>;
}

export interface MedicineBatchOption {
  id: number;
  batchNumber?: string | null;
  quantity?: number | null;
  expiryDate?: string | null;
}

export interface StockBatchRow {
  id: number;
  batchNumber?: string | null;
  quantity: number;
  expiryDate?: string | null;
  unitCost?: number | null;
  sellingPrice?: number | null;
}

export interface StockRow {
  medicineId: number;
  medicineName: string;
  genericName?: string | null;
  form?: string | null;
  strength?: string | null;
  reorderLevel?: number | null;
  totalQuantity?: number | null;
  totalValue?: number | null;
  sellingPrice?: number | null;
  unitPrice?: number | null;
  status?: string | null;
  batches?: StockBatchRow[];
}

export interface AdjustmentPayload {
  branchId?: number;
  medicineId: number;
  batchId?: number;
  quantityDelta: number;
  reason: string;
  notes?: string;
}

/* ------------------------------------------------------------------ */
/* Mappers                                                             */
/* ------------------------------------------------------------------ */

function asRows(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw;
  const page = (raw ?? {}) as any;
  return Array.isArray(page.content) ? page.content : [];
}

function asPage<T>(raw: unknown, map: (row: any) => T, fallbackPage?: { page: number; size: number }): PageResponse<T> {
  if (Array.isArray(raw)) {
    const content = raw.map(map);
    const size = fallbackPage?.size ?? content.length;
    const page = fallbackPage?.page ?? 0;
    return {
      content: content.slice(page * size, page * size + size),
      page,
      size,
      totalElements: content.length,
      totalPages: size > 0 ? Math.ceil(content.length / size) : 0,
      first: page === 0,
      last: page * size + size >= content.length,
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

function purchaseOrder(row: any): PurchaseOrder {
  const items: PurchaseOrderItem[] = (Array.isArray(row.items) ? row.items : []).map((item: any) => {
    const quantity = item.quantity ?? item.quantityOrdered ?? 0;
    const unitCost = item.unitCost ?? 0;
    return {
      id: item.id,
      medicineId: item.medicineId ?? null,
      itemName: item.itemName ?? item.medicineName ?? null,
      quantity,
      unitCost,
      receivedQuantity: item.receivedQuantity ?? null,
      total: item.total ?? quantity * unitCost,
    };
  });
  return {
    id: row.id,
    orderNumber: row.orderNumber ?? row.poNumber ?? `#${row.id}`,
    branchId: row.branchId,
    branchName: row.branchName ?? null,
    supplierId: row.supplierId,
    supplierName: row.supplierName ?? '',
    status: row.status,
    orderDate: row.orderDate ?? row.orderedAt ?? row.createdAt ?? '',
    expectedDate: row.expectedDate ?? row.expectedAt ?? null,
    receivedDate: row.receivedDate ?? row.receivedAt ?? null,
    totalAmount: row.totalAmount ?? row.totalCost ?? 0,
    notes: row.notes ?? null,
    items,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function stockTransfer(row: any): StockTransfer {
  const items: TransferItem[] = (Array.isArray(row.items) ? row.items : []).map((item: any) => ({
    id: item.id,
    medicineId: item.medicineId ?? null,
    itemName: item.itemName ?? item.medicineName ?? null,
    batchId: item.batchId ?? null,
    batchNumber: item.batchNumber ?? null,
    quantity: item.quantity ?? 0,
    receivedQuantity: item.receivedQuantity ?? null,
  }));
  return {
    id: row.id,
    transferNumber: row.transferNumber ?? `#${row.id}`,
    fromBranchId: row.fromBranchId,
    fromBranchName: row.fromBranchName ?? null,
    toBranchId: row.toBranchId,
    toBranchName: row.toBranchName ?? null,
    status: row.status,
    requestedAt: row.requestedAt ?? row.createdAt ?? null,
    approvedAt: row.approvedAt ?? null,
    dispatchedAt: row.dispatchedAt ?? null,
    receivedAt: row.receivedAt ?? null,
    notes: row.notes ?? null,
    items,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function stockBatch(row: any): StockBatchRow {
  return {
    id: row.id,
    batchNumber: row.batchNumber ?? null,
    quantity: row.quantity ?? row.quantityAvailable ?? row.quantityOnHand ?? 0,
    expiryDate: row.expiryDate ?? null,
    unitCost: row.unitCost ?? row.purchasePrice ?? null,
    sellingPrice: row.sellingPrice ?? null,
  };
}

function movement(row: any): MovementRow {
  const quantity = row.quantityDelta ?? row.quantity ?? 0;
  const reference =
    row.reference ??
    [row.referenceType, row.referenceId].filter((part) => part !== null && part !== undefined).join(' ') ??
    row.reason ??
    null;
  return {
    ...row,
    id: row.id,
    branchId: row.branchId,
    medicineId: row.medicineId ?? null,
    medicineName: row.medicineName ?? null,
    type: row.movementType ?? row.type ?? '',
    quantity,
    balanceAfter: row.quantityAfter ?? row.balanceAfter ?? null,
    reference: reference || null,
    performedBy:
      row.performedBy === null || row.performedBy === undefined ? null : String(row.performedBy),
    notes: row.notes ?? row.reason ?? null,
    createdAt: row.occurredAt ?? row.createdAt,
    updatedAt: row.occurredAt ?? row.updatedAt ?? row.createdAt,
  } as MovementRow;
}

/* ------------------------------------------------------------------ */
/* Suppliers                                                           */
/* ------------------------------------------------------------------ */

export function listSuppliers(params: {
  page?: number;
  size?: number;
  search?: string;
  active?: boolean;
  sort?: string;
}): Promise<PageResponse<SupplierRow>> {
  // `SupplierService.list()` is a bare, unfiltered array — search, active
  // filtering and paging happen here.
  return svcListSuppliers().then((raw) => {
    if (!Array.isArray(raw)) {
      return asPage<SupplierRow>(raw, (row) => row as SupplierRow);
    }
    const term = params.search?.trim().toLowerCase();
    let filtered = raw.map((row) => row as SupplierRow);
    if (params.active !== undefined) {
      filtered = filtered.filter((supplier) => supplier.active === params.active);
    }
    if (term) {
      filtered = filtered.filter((supplier) =>
        [supplier.name, supplier.code, supplier.contactPerson, supplier.email]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(term)),
      );
    }
    const size = params.size ?? 20;
    const index = params.page ?? 0;
    return {
      content: filtered.slice(index * size, index * size + size),
      page: index,
      size,
      totalElements: filtered.length,
      totalPages: size > 0 ? Math.ceil(filtered.length / size) : 0,
      first: index === 0,
      last: index * size + size >= filtered.length,
    };
  });
}

export function createSupplier(payload: SupplierPayloadInput): Promise<SupplierRow> {
  return svcCreateSupplier(payload as SupplierRequest).then(
    (row) => row as unknown as SupplierRow,
  );
}

export function updateSupplier(id: number, payload: SupplierPayloadInput): Promise<SupplierRow> {
  return svcUpdateSupplier(id, payload as SupplierRequest).then(
    (row) => row as unknown as SupplierRow,
  );
}

export function listSupplierOptions(): Promise<SupplierOption[]> {
  return svcListSuppliers().then((raw) =>
    asRows(raw)
      .filter((row) => row.active ?? true)
      .map((row) => ({ id: row.id, name: row.name, active: row.active ?? true })),
  );
}

export function listMedicineOptions(): Promise<MedicineOption[]> {
  return svcListMedicines({ active: true, page: 0, size: 200, sort: 'name,asc' } as any).then(
    (raw) =>
      asRows(raw).map((row) => ({
        id: row.id,
        name: row.name,
        strength: row.strength ?? null,
        form: row.form,
        unitPrice: row.unitPrice ?? row.sellingPrice ?? 0,
      })),
  );
}

/* ------------------------------------------------------------------ */
/* Stock + movements                                                   */
/* ------------------------------------------------------------------ */

export function getStockRows(branchId: number): Promise<StockRow[]> {
  return svcGetStock({ branchId, page: 0, size: 200 } as any).then(async (stockRaw) => {
    const stock = asRows(stockRaw);
    // Batches are read per medicine (`MedicineService.listBatches`).
    const batchLists = await Promise.all(
      stock.map((row) =>
        svcListBatches(row.medicineId, branchId).catch(() => [] as any[]),
      ),
    );
    const batchesByMedicine = new Map<number, StockBatchRow[]>();
    stock.forEach((row, index) => {
      batchesByMedicine.set(row.medicineId, asRows(batchLists[index]).map(stockBatch));
    });
    return stock.map((row) => {
      const totalQuantity = row.totalQuantity ?? row.quantityOnHand ?? 0;
      const lowStock =
        row.lowStock ??
        (typeof row.status === 'string' && row.status.toUpperCase().includes('LOW'));
      return {
        medicineId: row.medicineId,
        medicineName: row.medicineName ?? row.name ?? `Medicine #${row.medicineId}`,
        genericName: row.genericName ?? null,
        form: row.form ?? null,
        strength: row.strength ?? null,
        reorderLevel: row.reorderLevel ?? null,
        totalQuantity,
        totalValue: row.totalValue ?? row.stockValue ?? null,
        sellingPrice: row.sellingPrice ?? null,
        unitPrice: row.unitPrice ?? row.sellingPrice ?? row.unitCost ?? null,
        status:
          row.status ??
          (totalQuantity <= 0 ? 'OUT_OF_STOCK' : lowStock ? 'LOW_STOCK' : 'IN_STOCK'),
        batches: batchesByMedicine.get(row.medicineId) ?? [],
      };
    });
  });
}

export function adjustStock(payload: AdjustmentPayload): Promise<unknown> {
  return svcAdjustStock({
    branchId: payload.branchId,
    medicineId: payload.medicineId,
    batchId: payload.batchId,
    quantityDelta: payload.quantityDelta,
    reason: payload.reason,
    notes: payload.notes,
  } as any);
}

export function listMovements(params: {
  branchId?: number;
  type?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  size?: number;
  sort?: string;
}): Promise<PageResponse<MovementRow>> {
  return svcListMovements({
    branchId: params.branchId,
    movementType: params.type || undefined,
    type: params.type || undefined,
    fromDate: params.fromDate || undefined,
    toDate: params.toDate || undefined,
    page: params.page ?? 0,
    size: params.size ?? 20,
    sort: params.sort,
  } as any).then((raw) => asPage<MovementRow>(raw, movement));
}

export function listMedicineBatches(
  medicineId: number,
  branchId?: number | null,
): Promise<MedicineBatchOption[]> {
  return svcListBatches(medicineId, branchId ?? undefined).then(
    (raw) =>
      asRows(raw).map((row) => {
        const mapped = stockBatch(row);
        return {
          id: mapped.id,
          batchNumber: mapped.batchNumber,
          quantity: mapped.quantity,
          expiryDate: mapped.expiryDate,
        };
      }),
  );
}

export function listAccessibleBranches(): Promise<BranchSummaryDto[]> {
  return branchesApi.accessible();
}

/* ------------------------------------------------------------------ */
/* Purchase orders                                                     */
/* ------------------------------------------------------------------ */

export function listPurchaseOrders(params: {
  page?: number;
  size?: number;
  status?: string;
  sort?: string;
}): Promise<PageResponse<PurchaseOrder>> {
  return svcListPurchaseOrders({
    status: params.status || undefined,
    page: params.page ?? 0,
    size: params.size ?? 20,
    sort: params.sort,
  } as any).then((raw) => asPage<PurchaseOrder>(raw, purchaseOrder));
}

export function getPurchaseOrder(id: number): Promise<PurchaseOrder> {
  return svcGetPurchaseOrder(id).then((row) => purchaseOrder(row));
}

export function createPurchaseOrder(payload: PurchaseOrderPayload): Promise<PurchaseOrder> {
  return svcCreatePurchaseOrder({
    branchId: payload.branchId,
    supplierId: payload.supplierId,
    expectedDate: payload.expectedDate,
    expectedAt: `${payload.expectedDate}T00:00:00Z`,
    notes: payload.notes,
    items: payload.items.map((item) => ({
      medicineId: item.medicineId,
      quantity: item.quantity,
      quantityOrdered: item.quantity,
      unitCost: item.unitCost,
    })),
  } as any).then((row) => purchaseOrder(row));
}

export function approvePurchaseOrder(id: number): Promise<PurchaseOrder> {
  return svcApprovePurchaseOrder(id).then((row) => purchaseOrder(row));
}

export function receivePurchaseOrder(id: number, payload: ReceivePayload): Promise<PurchaseOrder> {
  return svcReceivePurchaseOrder(id, payload as any).then((row) => purchaseOrder(row));
}

/* ------------------------------------------------------------------ */
/* Stock transfers                                                     */
/* ------------------------------------------------------------------ */

export function listTransfers(params: {
  page?: number;
  size?: number;
  status?: string;
  sort?: string;
}): Promise<PageResponse<StockTransfer>> {
  return svcListTransfers({
    status: params.status || undefined,
    page: params.page ?? 0,
    size: params.size ?? 20,
    sort: params.sort,
  } as any).then((raw) => asPage<StockTransfer>(raw, stockTransfer));
}

/**
 * No single-transfer read exists in the service layer yet; resolve the row
 * through the list so the detail modal still renders header + actions.
 */
export function getTransfer(id: number): Promise<StockTransfer> {
  return svcListTransfers({ page: 0, size: 200 } as any).then((raw) => {
    const found = asRows(raw).find((row) => row.id === id);
    if (!found) throw new Error('Transfer not found.');
    return stockTransfer(found);
  });
}

export function createTransfer(payload: TransferPayload): Promise<StockTransfer> {
  return svcCreateTransfer(payload as any).then((row) => stockTransfer(row));
}

export function approveTransfer(id: number): Promise<StockTransfer> {
  return svcApproveTransfer(id).then((row) => stockTransfer(row));
}

export function dispatchTransfer(id: number): Promise<StockTransfer> {
  return svcDispatchTransfer(id).then((row) => stockTransfer(row));
}

export function receiveTransfer(id: number): Promise<StockTransfer> {
  return svcReceiveTransfer(id).then((row) => stockTransfer(row));
}

export function rejectTransfer(id: number, reason: string): Promise<StockTransfer> {
  return svcRejectTransfer(id, { reason, notes: reason } as any).then((row) =>
    stockTransfer(row),
  );
}
