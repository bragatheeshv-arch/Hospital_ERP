import { API_V1, get, post, put } from '@/api/client';
import type {
  PageResponse,
  PurchaseOrderDto,
  PurchaseOrderListParams,
  PurchaseOrderReceiveRequest,
  PurchaseOrderRequest,
  StockAdjustmentRequest,
  StockItemDto,
  StockListParams,
  StockMovementDto,
  StockMovementListParams,
  StockTransferDto,
  StockTransferListParams,
  StockTransferRejectRequest,
  StockTransferRequest,
  SupplierDto,
  SupplierRequest,
} from '@/types/domain';

const INVENTORY = `${API_V1}/inventory`;
const SUPPLIERS = `${INVENTORY}/suppliers`;
const STOCK = `${INVENTORY}/stock`;
const MOVEMENTS = `${INVENTORY}/movements`;
const PURCHASE_ORDERS = `${INVENTORY}/purchase-orders`;
const TRANSFERS = `${INVENTORY}/transfers`;

/**
 * NOTE: the inventory module has DTOs + services but no controller yet
 * (docs/api-documentation.md §3.15/§7). Paths follow the service signatures
 * (SupplierService / InventoryService / PurchaseOrderService /
 * StockTransferService); payloads mirror InventoryDtos exactly.
 * Re-verify paths when the controller lands.
 */

/** `SupplierService.list()` — bare array, organization-scoped, no params. */
export function listSuppliers(): Promise<SupplierDto[]> {
  return get<SupplierDto[]>(SUPPLIERS);
}

export function createSupplier(body: SupplierRequest): Promise<SupplierDto> {
  return post<SupplierDto>(SUPPLIERS, body);
}

export function updateSupplier(id: number, body: SupplierRequest): Promise<SupplierDto> {
  return put<SupplierDto>(`${SUPPLIERS}/${id}`, body);
}

/** Per-medicine branch aggregates (`InventoryService.listStock`). */
export function getStock(params: StockListParams = {}): Promise<PageResponse<StockItemDto>> {
  return get<PageResponse<StockItemDto>>(STOCK, { params });
}

/** Manual correction; the service returns the ledger movement it wrote. */
export function adjustStock(body: StockAdjustmentRequest): Promise<StockMovementDto> {
  return post<StockMovementDto>(`${STOCK}/adjust`, body);
}

/** Append-only movement ledger. */
export function listMovements(
  params: StockMovementListParams = {},
): Promise<PageResponse<StockMovementDto>> {
  return get<PageResponse<StockMovementDto>>(MOVEMENTS, { params });
}

/** `/api/v1/inventory/purchase-orders`. */
export function listPurchaseOrders(
  params: PurchaseOrderListParams = {},
): Promise<PageResponse<PurchaseOrderDto>> {
  return get<PageResponse<PurchaseOrderDto>>(PURCHASE_ORDERS, { params });
}

export function getPurchaseOrder(id: number): Promise<PurchaseOrderDto> {
  return get<PurchaseOrderDto>(`${PURCHASE_ORDERS}/${id}`);
}

export function createPurchaseOrder(body: PurchaseOrderRequest): Promise<PurchaseOrderDto> {
  return post<PurchaseOrderDto>(PURCHASE_ORDERS, body);
}

/** `PurchaseOrderService.approve(id)` — no request body. */
export function approvePurchaseOrder(id: number): Promise<PurchaseOrderDto> {
  return post<PurchaseOrderDto>(`${PURCHASE_ORDERS}/${id}/approve`);
}

export function receivePurchaseOrder(
  id: number,
  body: PurchaseOrderReceiveRequest,
): Promise<PurchaseOrderDto> {
  return post<PurchaseOrderDto>(`${PURCHASE_ORDERS}/${id}/receive`, body);
}

/** `/api/v1/inventory/transfers` — cross-branch stock movement. */
export function listTransfers(
  params: StockTransferListParams = {},
): Promise<PageResponse<StockTransferDto>> {
  return get<PageResponse<StockTransferDto>>(TRANSFERS, { params });
}

export function createTransfer(body: StockTransferRequest): Promise<StockTransferDto> {
  return post<StockTransferDto>(TRANSFERS, body);
}

/** `StockTransferService.approve/dispatch/receive(id)` — no request bodies. */
export function approveTransfer(id: number): Promise<StockTransferDto> {
  return post<StockTransferDto>(`${TRANSFERS}/${id}/approve`);
}

export function dispatchTransfer(id: number): Promise<StockTransferDto> {
  return post<StockTransferDto>(`${TRANSFERS}/${id}/dispatch`);
}

export function receiveTransfer(id: number): Promise<StockTransferDto> {
  return post<StockTransferDto>(`${TRANSFERS}/${id}/receive`);
}

export function rejectTransfer(
  id: number,
  body: StockTransferRejectRequest = {},
): Promise<StockTransferDto> {
  return post<StockTransferDto>(`${TRANSFERS}/${id}/reject`, body);
}

export const inventoryApi = {
  listSuppliers,
  createSupplier,
  updateSupplier,
  getStock,
  adjustStock,
  listMovements,
  listPurchaseOrders,
  getPurchaseOrder,
  createPurchaseOrder,
  approvePurchaseOrder,
  receivePurchaseOrder,
  listTransfers,
  createTransfer,
  approveTransfer,
  dispatchTransfer,
  receiveTransfer,
  rejectTransfer,
};
