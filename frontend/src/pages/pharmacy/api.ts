/**
 * Pharmacy data layer.
 *
 * Every call delegates to the documented `src/services/*` functions by name
 * (`pharmacy`, `consultations.pendingDispense`, `patients`, `doctors`,
 * `branches.accessible`); this module only adapts payloads/results between
 * the service/domain shapes and the page contracts below, which mirror the
 * backend `PharmacyDtos` records. No raw URLs live here.
 *
 * Backend constraints honoured at this boundary:
 * - `DispenseRequest` needs `branchId` + `prescriptionId` + `patientId` and
 *   every item needs a `batchId` (`DispenseItemRequest`).
 * - `MedicineBatchRequest` needs `branchId`, `purchasePrice` and
 *   `quantityOnHand`; `MedicineRequest` binds `manufacturer`, not `brand`.
 * - `GET /prescriptions/pending-dispense` returns a plain list.
 * - Stock alerts come back as `{ lowStock, expiringBatches }`
 *   (`DispensingService.stockAlerts`) or a flat alert list, depending on
 *   which service revision answers — both are normalised here.
 */
import { pendingDispense as svcPendingDispense } from '@/services/consultations';
import { getDoctor as svcGetDoctor } from '@/services/doctors';
import {
  createBatch as svcCreateBatch,
  createMedicine as svcCreateMedicine,
  dispense as svcDispense,
  listBatches as svcListBatches,
  listMedicines as svcListMedicines,
  stockAlerts as svcStockAlerts,
  updateMedicine as svcUpdateMedicine,
} from '@/services/pharmacy';
import { getPatient as svcGetPatient } from '@/services/patients';
import { branchesApi } from '@/services/branches';
import type { BranchSummaryDto } from '@/types/domain';
import type { PageResponse } from '@/types/api';

/* eslint-disable @typescript-eslint/no-explicit-any -- boundary mapping to service shapes. */

/* ------------------------------------------------------------------ */
/* Page contracts                                                      */
/* ------------------------------------------------------------------ */

export interface PrescriptionLine {
  id?: number;
  medicineId?: number | null;
  medicineName: string;
  dosage?: string | null;
  frequency?: string | null;
  durationDays?: number | null;
  quantity?: number | null;
  instructions?: string | null;
}

export interface PendingPrescription {
  id: number;
  branchId: number;
  consultationId?: number | null;
  patientId: number;
  doctorId?: number | null;
  patientName?: string | null;
  patientNumber?: string | null;
  doctorName?: string | null;
  status?: string | null;
  notes?: string | null;
  issuedAt?: string | null;
  createdAt?: string | null;
  items: PrescriptionLine[];
}

export interface PharmacyMedicine {
  id: number;
  code?: string | null;
  name: string;
  genericName?: string | null;
  brand?: string | null;
  category?: string | null;
  form: string;
  strength?: string | null;
  unitPrice: number;
  sellingPrice?: number | null;
  reorderLevel?: number | null;
  totalStock?: number | null;
  stockOnHand?: number | null;
  active: boolean;
}

export interface MedicineBatch {
  id: number;
  medicineId?: number | null;
  branchId?: number | null;
  batchNumber?: string | null;
  quantity?: number | null;
  quantityOnHand?: number | null;
  unitCost?: number | null;
  purchasePrice?: number | null;
  sellingPrice?: number | null;
  expiryDate?: string | null;
  receivedAt?: string | null;
}

export interface StockAlertRow {
  id?: number;
  medicineId?: number | null;
  medicineName: string;
  batchNumber?: string | null;
  quantity?: number | null;
  reorderLevel?: number | null;
  expiryDate?: string | null;
  daysToExpiry?: number | null;
  severity?: string | null;
}

export interface StockAlertsResponse {
  lowStock: StockAlertRow[];
  expiringBatches: StockAlertRow[];
}

export interface PatientLabel {
  id: number;
  fullName?: string | null;
  patientNumber?: string | null;
}

export interface DoctorLabel {
  id: number;
  fullName?: string | null;
}

export interface MedicinePayload {
  name: string;
  genericName?: string;
  brand?: string;
  category?: string;
  form: string;
  strength?: string;
  unitPrice: number;
  reorderLevel?: number;
  active: boolean;
}

export interface BatchPayload {
  medicineId: number;
  branchId?: number;
  batchNumber: string;
  quantity: number;
  unitCost: number;
  sellingPrice?: number;
  expiryDate: string;
}

export interface DispensePayloadItem {
  medicineId: number;
  batchId: number;
  quantity: number;
  dosage?: string;
  instructions?: string;
}

export interface DispensePayload {
  branchId: number;
  prescriptionId: number;
  patientId: number;
  items: DispensePayloadItem[];
}

/* ------------------------------------------------------------------ */
/* Mappers                                                             */
/* ------------------------------------------------------------------ */

function medicine(row: any): PharmacyMedicine {
  return {
    ...row,
    id: row.id,
    code: row.code ?? null,
    name: row.name,
    genericName: row.genericName ?? null,
    brand: row.brand ?? row.manufacturer ?? null,
    category: row.category ?? null,
    form: row.form,
    strength: row.strength ?? null,
    unitPrice: row.unitPrice ?? row.sellingPrice ?? 0,
    sellingPrice: row.sellingPrice ?? null,
    reorderLevel: row.reorderLevel ?? null,
    totalStock: row.totalStock ?? row.stockOnHand ?? null,
    stockOnHand: row.stockOnHand ?? row.totalStock ?? null,
    active: row.active ?? true,
  };
}

function batch(row: any): MedicineBatch {
  const quantity = row.quantity ?? row.quantityAvailable ?? row.quantityOnHand ?? null;
  return {
    ...row,
    id: row.id,
    medicineId: row.medicineId ?? null,
    branchId: row.branchId ?? null,
    batchNumber: row.batchNumber ?? null,
    quantity,
    quantityOnHand: row.quantityOnHand ?? quantity,
    unitCost: row.unitCost ?? row.purchasePrice ?? null,
    purchasePrice: row.purchasePrice ?? row.unitCost ?? null,
    sellingPrice: row.sellingPrice ?? null,
    expiryDate: row.expiryDate ?? null,
    receivedAt: row.receivedAt ?? row.createdAt ?? null,
  };
}

function asRows(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw;
  const page = (raw ?? {}) as any;
  return Array.isArray(page.content) ? page.content : [];
}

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

/* ------------------------------------------------------------------ */
/* Calls                                                               */
/* ------------------------------------------------------------------ */

export function listMedicines(params: {
  search?: string;
  category?: string;
  active?: boolean;
  page?: number;
  size?: number;
  sort?: string;
}): Promise<PageResponse<PharmacyMedicine>> {
  return svcListMedicines({
    search: params.search?.trim() || undefined,
    category: params.category?.trim() || undefined,
    active: params.active,
    page: params.page ?? 0,
    size: params.size ?? 20,
    sort: params.sort,
  } as any).then((raw) => asPage<PharmacyMedicine>(raw, medicine));
}

export function createMedicine(payload: MedicinePayload): Promise<PharmacyMedicine> {
  return svcCreateMedicine({ ...payload, manufacturer: payload.brand } as any).then((row) =>
    medicine(row),
  );
}

export function updateMedicine(
  id: number,
  payload: MedicinePayload,
): Promise<PharmacyMedicine> {
  return svcUpdateMedicine(id, { ...payload, manufacturer: payload.brand } as any).then((row) =>
    medicine(row),
  );
}

/** Stock lots for one medicine (branch-scoped when a branch is known). */
export function listMedicineBatches(
  medicineId: number,
  branchId?: number | null,
): Promise<MedicineBatch[]> {
  return svcListBatches(medicineId, branchId ?? undefined).then((raw) =>
    asRows(raw).map(batch),
  );
}

export function createBatch(payload: BatchPayload): Promise<MedicineBatch> {
  return svcCreateBatch(payload.medicineId, {
    branchId: payload.branchId,
    batchNumber: payload.batchNumber.trim(),
    expiryDate: payload.expiryDate,
    quantityOnHand: payload.quantity,
    purchasePrice: payload.unitCost,
    sellingPrice: payload.sellingPrice ?? 0,
  } as any).then((row) => batch(row));
}

/** ISSUED prescriptions awaiting dispense (`GET /prescriptions/pending-dispense`). */
export function listPendingPrescriptions(
  branchId: number,
): Promise<PendingPrescription[]> {
  return svcPendingDispense({ branchId }).then((raw) =>
    asRows(raw).map((row) => row as PendingPrescription),
  );
}

export function dispense(payload: DispensePayload): Promise<unknown> {
  return svcDispense(payload as any);
}

export function getStockAlerts(branchId: number): Promise<StockAlertsResponse> {
  return svcStockAlerts({ branchId }).then((raw) => {
    const source = raw as any;
    if (source && !Array.isArray(source)) {
      const low = source.lowStock ?? source.lowStockMedicines ?? [];
      const expiring = source.expiringBatches ?? source.expiring ?? [];
      return {
        lowStock: (Array.isArray(low) ? low : []).map((row: any) => ({
          medicineId: row.medicineId ?? null,
          medicineName: row.medicineName ?? '',
          quantity: row.quantity ?? row.totalQuantity ?? row.quantityOnHand ?? null,
          reorderLevel: row.reorderLevel ?? null,
          severity: row.severity ?? 'LOW_STOCK',
        })),
        expiringBatches: (Array.isArray(expiring) ? expiring : []).map((row: any) => ({
          id: row.batchId ?? row.id,
          medicineId: row.medicineId ?? null,
          medicineName: row.medicineName ?? '',
          batchNumber: row.batchNumber ?? null,
          expiryDate: row.expiryDate ?? null,
          daysToExpiry: row.daysToExpiry ?? null,
          quantity: row.quantity ?? row.quantityOnHand ?? null,
        })),
      };
    }
    const rows = Array.isArray(source) ? source : [];
    return {
      lowStock: rows
        .filter(
          (row: any) =>
            row.severity === 'LOW_STOCK' ||
            row.severity === 'OUT_OF_STOCK' ||
            (row.deficit ?? 0) > 0,
        )
        .map((row: any) => ({
          medicineId: row.medicineId ?? null,
          medicineName: row.medicineName ?? '',
          quantity: row.quantityOnHand ?? row.quantity ?? null,
          reorderLevel: row.reorderLevel ?? null,
          severity: row.severity ?? 'LOW_STOCK',
        })),
      expiringBatches: rows
        .filter((row: any) => Boolean(row.earliestExpiry))
        .map((row: any) => ({
          medicineId: row.medicineId ?? null,
          medicineName: row.medicineName ?? '',
          expiryDate: row.earliestExpiry,
          quantity: row.quantityOnHand ?? row.quantity ?? null,
        })),
    };
  });
}

export function listAccessibleBranches(): Promise<BranchSummaryDto[]> {
  return branchesApi.accessible();
}

export function getPatientLabel(id: number): Promise<PatientLabel> {
  return svcGetPatient(id).then((row) => {
    const patient = row as any;
    return {
      id: patient.id,
      fullName:
        patient.fullName ??
        [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(' '),
      patientNumber: patient.patientNumber ?? null,
    };
  });
}

export function getDoctorLabel(id: number): Promise<DoctorLabel> {
  return svcGetDoctor(id).then((row) => ({ id: row.id, fullName: row.fullName ?? null }));
}
