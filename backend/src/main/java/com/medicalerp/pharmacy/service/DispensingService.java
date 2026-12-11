package com.medicalerp.pharmacy.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.consultation.entity.Prescription;
import com.medicalerp.consultation.entity.PrescriptionStatus;
import com.medicalerp.consultation.repository.PrescriptionRepository;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.inventory.entity.MovementType;
import com.medicalerp.inventory.service.InventoryService;
import com.medicalerp.pharmacy.dto.PharmacyDtos.DispenseItemRequest;
import com.medicalerp.pharmacy.dto.PharmacyDtos.DispenseRequest;
import com.medicalerp.pharmacy.dto.PharmacyDtos.DispensingDto;
import com.medicalerp.pharmacy.dto.PharmacyDtos.DispensingItemDto;
import com.medicalerp.pharmacy.dto.PharmacyDtos.ExpiringBatchDto;
import com.medicalerp.pharmacy.dto.PharmacyDtos.LowStockDto;
import com.medicalerp.pharmacy.dto.PharmacyDtos.StockAlertsDto;
import com.medicalerp.pharmacy.entity.Dispensing;
import com.medicalerp.pharmacy.entity.DispensingItem;
import com.medicalerp.pharmacy.entity.Medicine;
import com.medicalerp.pharmacy.entity.MedicineBatch;
import com.medicalerp.pharmacy.repository.DispensingItemRepository;
import com.medicalerp.pharmacy.repository.DispensingRepository;
import com.medicalerp.pharmacy.repository.MedicineBatchRepository;
import com.medicalerp.pharmacy.repository.MedicineRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Dispensing is the critical pharmacy transaction: batch rows are pessimistically
 * locked, expiry and stock are re-checked inside the lock, and every write
 * (quantities, dispensing, items, ledger) commits or rolls back as one unit.
 */
@Service
public class DispensingService {

    private static final int MAX_PAGE_SIZE = 100;

    private final DispensingRepository dispensingRepository;
    private final DispensingItemRepository dispensingItemRepository;
    private final MedicineBatchRepository batchRepository;
    private final MedicineRepository medicineRepository;
    private final BranchRepository branchRepository;
    private final PrescriptionRepository prescriptionRepository;
    private final InventoryService inventoryService;
    private final AuditService auditService;

    public DispensingService(DispensingRepository dispensingRepository,
                             DispensingItemRepository dispensingItemRepository,
                             MedicineBatchRepository batchRepository,
                             MedicineRepository medicineRepository,
                             BranchRepository branchRepository,
                             PrescriptionRepository prescriptionRepository,
                             InventoryService inventoryService,
                             AuditService auditService) {
        this.dispensingRepository = dispensingRepository;
        this.dispensingItemRepository = dispensingItemRepository;
        this.batchRepository = batchRepository;
        this.medicineRepository = medicineRepository;
        this.branchRepository = branchRepository;
        this.prescriptionRepository = prescriptionRepository;
        this.inventoryService = inventoryService;
        this.auditService = auditService;
    }

    @Transactional
    public DispensingDto dispense(DispenseRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        SecurityUtils.assertBranchAccess(request.branchId());
        Branch branch = requireBranch(request.branchId(), organizationId);

        if (dispensingRepository.existsByPrescriptionId(request.prescriptionId())) {
            throw ApiException.conflict("Prescription already dispensed");
        }

        // Load the prescription up front (fail before touching stock) so its
        // status can flip to DISPENSED in this same transaction below.
        // PrescriptionRepository has no dependency back on pharmacy, so this
        // introduces no circular bean graph. Mirror Long getters are used
        // because Prescription carries plain organizationId/branchId columns.
        Prescription prescription = prescriptionRepository.findById(request.prescriptionId())
                .orElseThrow(() -> ApiException.notFound("Prescription"));
        if (!organizationId.equals(prescription.getOrganizationId())) {
            throw ApiException.branchDenied();
        }
        if (!request.branchId().equals(prescription.getBranchId())) {
            throw ApiException.badRequest("Prescription does not belong to this branch");
        }
        if (prescription.getStatus() == PrescriptionStatus.DISPENSED) {
            throw ApiException.conflict("Prescription already dispensed");
        }
        if (prescription.getStatus() != PrescriptionStatus.ISSUED
                && prescription.getStatus() != PrescriptionStatus.PARTIALLY_DISPENSED) {
            throw ApiException.conflict("Prescription is not issued for dispensing");
        }

        Long pharmacistId = SecurityUtils.currentUserId();
        LocalDate today = LocalDate.now();

        // Lock in a deterministic order to keep concurrent dispensings deadlock-free.
        List<DispenseItemRequest> ordered = request.items().stream()
                .sorted(Comparator.comparing(DispenseItemRequest::batchId))
                .toList();

        List<LockedLine> lines = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;

        for (DispenseItemRequest line : ordered) {
            MedicineBatch batch = batchRepository.findByIdForUpdate(line.batchId())
                    .orElseThrow(() -> ApiException.notFound("Medicine batch"));
            if (!batch.getBranch().getId().equals(branch.getId())) {
                throw ApiException.badRequest("Batch " + batch.getBatchNumber() + " does not belong to this branch");
            }
            if (!batch.getMedicine().getId().equals(line.medicineId())) {
                throw ApiException.badRequest("Batch " + batch.getBatchNumber()
                        + " does not contain the requested medicine");
            }
            if (!batch.getExpiryDate().isAfter(today)) {
                throw ApiException.badRequest("Batch " + batch.getBatchNumber()
                        + " expired on " + batch.getExpiryDate() + " and cannot be dispensed");
            }
            int available = batch.getQuantityOnHand();
            if (available < line.quantity()) {
                throw new ApiException(ErrorCode.INSUFFICIENT_STOCK, HttpStatus.CONFLICT,
                        "Insufficient stock for " + batch.getMedicine().getName() + " batch "
                                + batch.getBatchNumber() + ": requested " + line.quantity()
                                + ", available " + available);
            }

            batch.setQuantityOnHand(available - line.quantity());
            batchRepository.save(batch);

            BigDecimal unitPrice = batch.getSellingPrice();
            BigDecimal lineTotal = unitPrice.multiply(BigDecimal.valueOf(line.quantity()))
                    .setScale(2, RoundingMode.HALF_UP);
            total = total.add(lineTotal);
            lines.add(new LockedLine(batch.getMedicine(), batch, line.quantity(), unitPrice, lineTotal));
        }

        Dispensing dispensing = new Dispensing();
        dispensing.setOrganization(branch.getOrganization());
        dispensing.setBranch(branch);
        dispensing.setPrescriptionId(request.prescriptionId());
        dispensing.setPatientId(request.patientId());
        dispensing.setPharmacistId(pharmacistId);
        dispensing.setDispensedAt(Instant.now());
        dispensing.setTotalAmount(total.setScale(2, RoundingMode.HALF_UP));
        dispensing.setNotes(trimToNull(request.notes()));
        dispensing = dispensingRepository.save(dispensing);

        List<DispensingItemDto> itemDtos = new ArrayList<>();
        for (LockedLine line : lines) {
            DispensingItem item = new DispensingItem();
            item.setDispensing(dispensing);
            item.setMedicine(line.medicine());
            item.setBatch(line.batch());
            item.setQuantity(line.quantity());
            item.setUnitPrice(line.unitPrice());
            item.setLineTotal(line.lineTotal());
            item = dispensingItemRepository.save(item);
            itemDtos.add(DispensingItemDto.from(item));

            inventoryService.recordMovement(branch, line.medicine(), line.batch(),
                    MovementType.DISPENSING, -line.quantity(), "DISPENSING", dispensing.getId(),
                    "Dispensed against prescription " + request.prescriptionId(), pharmacistId);
        }

        // Flip the prescription in the same transaction: pending-dispense
        // lists only ISSUED/PARTIALLY_DISPENSED rows, so a committed dispense
        // drops it from that list atomically, and a rollback restores ISSUED.
        prescription.setStatus(PrescriptionStatus.DISPENSED);
        prescriptionRepository.save(prescription);

        audit(branch.getId(), AuditActions.DISPENSING_RECORDED, "Dispensing", dispensing.getId(),
                "Dispensed " + lines.size() + " line(s) for prescription "
                        + request.prescriptionId() + ", total " + dispensing.getTotalAmount());

        return DispensingDto.from(dispensing, itemDtos);
    }

    @Transactional(readOnly = true)
    public PageResponse<DispensingDto> list(Long branchId, Long patientId, LocalDate from, LocalDate to,
                                            int page, int size) {
        SecurityUtils.assertBranchAccess(branchId);
        Long organizationId = SecurityUtils.currentOrgId();

        Specification<Dispensing> spec = (root, query, cb) ->
                cb.equal(root.get("organization").get("id"), organizationId);
        spec = spec.and((root, query, cb) -> cb.equal(root.get("branch").get("id"), branchId));
        if (patientId != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("patientId"), patientId));
        }
        if (from != null) {
            Instant start = from.atStartOfDay(ZoneOffset.UTC).toInstant();
            spec = spec.and((root, query, cb) -> cb.greaterThanOrEqualTo(root.get("dispensedAt"), start));
        }
        if (to != null) {
            Instant end = to.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
            spec = spec.and((root, query, cb) -> cb.lessThan(root.get("dispensedAt"), end));
        }

        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(1, Math.min(size, MAX_PAGE_SIZE)),
                Sort.by(Sort.Direction.DESC, "dispensedAt").and(Sort.by(Sort.Direction.DESC, "id")));
        Page<Dispensing> result = dispensingRepository.findAll(spec, pageable);

        List<Long> dispensingIds = result.getContent().stream().map(Dispensing::getId).toList();
        Map<Long, List<DispensingItemDto>> itemsByDispensing = dispensingIds.isEmpty()
                ? Map.of()
                : dispensingItemRepository.findByDispensingIdIn(dispensingIds).stream()
                .collect(Collectors.groupingBy(
                        item -> item.getDispensing().getId(),
                        Collectors.mapping(DispensingItemDto::from, Collectors.toList())));

        return PageResponse.from(result, dispensing -> DispensingDto.from(
                dispensing,
                itemsByDispensing.getOrDefault(dispensing.getId(), List.of())));
    }

    @Transactional(readOnly = true)
    public StockAlertsDto stockAlerts(Long branchId) {
        SecurityUtils.assertBranchAccess(branchId);
        Long organizationId = SecurityUtils.currentOrgId();
        LocalDate today = LocalDate.now();

        List<Medicine> medicines = medicineRepository.findAll((root, query, cb) -> cb.and(
                cb.equal(root.get("organization").get("id"), organizationId),
                cb.equal(root.get("active"), true)));

        Map<Long, Long> totals = medicines.isEmpty()
                ? Map.of()
                : batchRepository.aggregateStock(branchId, medicines.stream().map(Medicine::getId).toList())
                .stream()
                .collect(Collectors.toMap(
                        MedicineBatchRepository.MedicineStockAggregate::getMedicineId,
                        row -> row.getTotalQuantity() == null ? 0L : row.getTotalQuantity()));

        List<LowStockDto> lowStock = medicines.stream()
                .map(medicine -> new LowStockDto(
                        medicine.getId(),
                        medicine.getName(),
                        medicine.getGenericName(),
                        medicine.getReorderLevel(),
                        totals.getOrDefault(medicine.getId(), 0L)))
                .filter(dto -> dto.totalQuantity() <= dto.reorderLevel())
                .sorted(Comparator.comparing(LowStockDto::medicineName))
                .toList();

        List<ExpiringBatchDto> expiring = batchRepository.findExpiringBefore(branchId, today.plusDays(60)).stream()
                .map(batch -> new ExpiringBatchDto(
                        batch.getId(),
                        batch.getMedicine().getId(),
                        batch.getMedicine().getName(),
                        batch.getBatchNumber(),
                        batch.getExpiryDate(),
                        ChronoUnit.DAYS.between(today, batch.getExpiryDate()),
                        batch.getQuantityOnHand()))
                .toList();

        return new StockAlertsDto(lowStock, expiring);
    }

    private Branch requireBranch(Long branchId, Long organizationId) {
        Branch branch = branchRepository.findById(branchId)
                .orElseThrow(() -> ApiException.notFound("Branch"));
        if (!branch.getOrganization().getId().equals(organizationId)) {
            throw ApiException.branchDenied();
        }
        return branch;
    }

    private String trimToNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private void audit(Long branchId, String action, String entityType, Long entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                principal.getOrganizationId(), branchId, principal.getUserId(), principal.getEmail(),
                action, entityType, entityId == null ? null : entityId.toString(),
                details, CorrelationIdFilter.current(), null));
    }

    private record LockedLine(Medicine medicine, MedicineBatch batch, int quantity,
                              BigDecimal unitPrice, BigDecimal lineTotal) {}
}
