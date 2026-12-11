import { API_V1, get, post, put } from '@/api/client';
import type {
  DispenseListParams,
  DispenseRecordDto,
  DispenseRequest,
  MedicineBatchDto,
  MedicineBatchRequest,
  MedicineDto,
  MedicineListParams,
  MedicineRequest,
  PageResponse,
  StockAlertParams,
  StockAlertsDto,
} from '@/types/domain';

const PHARMACY = `${API_V1}/pharmacy`;
const MEDICINES = `${PHARMACY}/medicines`;

/**
 * NOTE: the pharmacy module has DTOs + services but no controller yet
 * (docs/api-documentation.md §3.15/§7). Paths below follow the service
 * signatures (MedicineService / DispensingService); payloads mirror
 * PharmacyDtos exactly. Re-verify paths when the controller lands.
 */

/** `/api/v1/pharmacy/medicines` — catalog. */
export function listMedicines(params: MedicineListParams = {}): Promise<PageResponse<MedicineDto>> {
  return get<PageResponse<MedicineDto>>(MEDICINES, { params });
}

export function getMedicine(id: number): Promise<MedicineDto> {
  return get<MedicineDto>(`${MEDICINES}/${id}`);
}

export function createMedicine(body: MedicineRequest): Promise<MedicineDto> {
  return post<MedicineDto>(MEDICINES, body);
}

export function updateMedicine(id: number, body: MedicineRequest): Promise<MedicineDto> {
  return put<MedicineDto>(`${MEDICINES}/${id}`, body);
}

/**
 * Batches nest under their medicine (`MedicineService.listBatches/addBatch`):
 * `GET|POST /pharmacy/medicines/{medicineId}/batches`. The list is a bare
 * array, optionally narrowed with `?branchId=`.
 */
export function listBatches(
  medicineId: number,
  branchId?: number,
): Promise<MedicineBatchDto[]> {
  return get<MedicineBatchDto[]>(`${MEDICINES}/${medicineId}/batches`, {
    params: branchId !== undefined ? { branchId } : undefined,
  });
}

export function createBatch(
  medicineId: number,
  body: MedicineBatchRequest,
): Promise<MedicineBatchDto> {
  return post<MedicineBatchDto>(`${MEDICINES}/${medicineId}/batches`, body);
}

/** Single-transaction dispense against a prescription; every line names its batch. */
export function dispense(body: DispenseRequest): Promise<DispenseRecordDto> {
  return post<DispenseRecordDto>(`${PHARMACY}/dispensings`, body);
}

export function listDispensings(
  params: DispenseListParams,
): Promise<PageResponse<DispenseRecordDto>> {
  return get<PageResponse<DispenseRecordDto>>(`${PHARMACY}/dispensings`, { params });
}

/** `DispensingService.stockAlerts(branchId)` — one object holding both lists. */
export function stockAlerts(params: StockAlertParams = {}): Promise<StockAlertsDto> {
  return get<StockAlertsDto>(`${PHARMACY}/stock-alerts`, { params });
}

export const pharmacyApi = {
  listMedicines,
  getMedicine,
  createMedicine,
  updateMedicine,
  listBatches,
  createBatch,
  dispense,
  listDispensings,
  stockAlerts,
};
