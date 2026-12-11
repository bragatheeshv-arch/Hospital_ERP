package com.medicalerp.inventory.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.inventory.dto.InventoryDtos.AdjustmentRequest;
import com.medicalerp.inventory.dto.InventoryDtos.MovementDto;
import com.medicalerp.inventory.dto.InventoryDtos.StockItemDto;
import com.medicalerp.inventory.entity.MovementType;
import com.medicalerp.inventory.entity.StockMovement;
import com.medicalerp.inventory.repository.StockMovementRepository;
import com.medicalerp.pharmacy.entity.Medicine;
import com.medicalerp.pharmacy.entity.MedicineBatch;
import com.medicalerp.pharmacy.repository.MedicineBatchRepository;
import com.medicalerp.pharmacy.repository.MedicineRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/** Branch stock aggregation, manual adjustments and the signed movement ledger. */
@Service
public class InventoryService {

    private static final int MAX_PAGE_SIZE = 100;

    private final MedicineRepository medicineRepository;
    private final MedicineBatchRepository batchRepository;
    private final StockMovementRepository movementRepository;
    private final BranchRepository branchRepository;
    private final AuditService auditService;

    public InventoryService(MedicineRepository medicineRepository,
                            MedicineBatchRepository batchRepository,
                            StockMovementRepository movementRepository,
                            BranchRepository branchRepository,
                            AuditService auditService) {
        this.medicineRepository = medicineRepository;
        this.batchRepository = batchRepository;
        this.movementRepository = movementRepository;
        this.branchRepository = branchRepository;
        this.auditService = auditService;
    }

    /** Stock on hand per medicine, aggregated across all batches at the branch. */
    @Transactional(readOnly = true)
    public PageResponse<StockItemDto> listStock(Long branchId, String search, int page, int size) {
        SecurityUtils.assertBranchAccess(branchId);
        Long organizationId = SecurityUtils.currentOrgId();

        Pageable pageable = PageRequest.of(pageNumber(page), pageSize(size), Sort.by(Sort.Direction.ASC, "name"));
        Specification<Medicine> spec = (root, query, cb) ->
                cb.equal(root.get("organization").get("id"), organizationId);
        spec = spec.and((root, query, cb) -> cb.equal(root.get("active"), true));
        if (search != null && !search.isBlank()) {
            String like = "%" + search.trim().toLowerCase() + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("name")), like),
                    cb.like(cb.lower(root.get("genericName")), like),
                    cb.like(cb.lower(root.get("category")), like)));
        }

        Page<Medicine> medicines = medicineRepository.findAll(spec, pageable);
        List<Long> medicineIds = medicines.getContent().stream().map(Medicine::getId).toList();
        Map<Long, MedicineBatchRepository.MedicineStockAggregate> stock = medicineIds.isEmpty()
                ? Map.of()
                : batchRepository.aggregateStock(branchId, medicineIds).stream()
                .collect(Collectors.toMap(MedicineBatchRepository.MedicineStockAggregate::getMedicineId, row -> row));

        return PageResponse.from(medicines, medicine -> {
            MedicineBatchRepository.MedicineStockAggregate row = stock.get(medicine.getId());
            long total = row == null || row.getTotalQuantity() == null ? 0L : row.getTotalQuantity();
            long batches = row == null || row.getBatchCount() == null ? 0L : row.getBatchCount();
            LocalDate earliest = row == null ? null : row.getEarliestExpiry();
            return new StockItemDto(
                    medicine.getId(),
                    medicine.getName(),
                    medicine.getGenericName(),
                    medicine.getCategory(),
                    medicine.getForm(),
                    medicine.getStrength(),
                    medicine.getReorderLevel(),
                    total,
                    batches,
                    earliest,
                    total <= medicine.getReorderLevel());
        });
    }

    /** Manual stock correction. Requires a reason; a negative result is rejected. */
    @Transactional
    public MovementDto adjust(AdjustmentRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        SecurityUtils.assertBranchAccess(request.branchId());
        Branch branch = requireBranch(request.branchId(), organizationId);

        if (request.quantityDelta() == 0) {
            throw ApiException.badRequest("Adjustment quantity must be non-zero");
        }
        Medicine medicine = medicineRepository.findByIdAndOrganizationId(request.medicineId(), organizationId)
                .orElseThrow(() -> ApiException.notFound("Medicine"));

        MedicineBatch batch;
        if (request.batchId() != null) {
            batch = batchRepository.findByIdForUpdate(request.batchId())
                    .orElseThrow(() -> ApiException.notFound("Medicine batch"));
            if (!batch.getBranch().getId().equals(branch.getId())) {
                throw ApiException.badRequest("Batch does not belong to this branch");
            }
            if (!batch.getMedicine().getId().equals(medicine.getId())) {
                throw ApiException.badRequest("Batch does not contain the requested medicine");
            }
        } else {
            List<MedicineBatch> candidates = batchRepository.findByBranchAndMedicine(branch.getId(), medicine.getId());
            if (candidates.isEmpty()) {
                throw ApiException.badRequest("No batch exists for this medicine at the branch; provide batchId");
            }
            batch = batchRepository.findByIdForUpdate(candidates.get(0).getId())
                    .orElseThrow(() -> ApiException.notFound("Medicine batch"));
        }

        int updated = batch.getQuantityOnHand() + request.quantityDelta();
        if (updated < 0) {
            throw ApiException.badRequest("Adjustment would leave negative stock for " + medicine.getName());
        }
        batch.setQuantityOnHand(updated);
        batchRepository.save(batch);

        StockMovement movement = recordMovement(branch, medicine, batch, MovementType.ADJUSTMENT,
                request.quantityDelta(), "ADJUSTMENT", null, request.reason().trim(), SecurityUtils.currentUserId());

        audit(branch.getId(), AuditActions.INVENTORY_ADJUSTED, "StockMovement", movement.getId(),
                "Adjusted " + medicine.getName() + " batch " + batch.getBatchNumber()
                        + " by " + request.quantityDelta() + " to " + updated + ": " + request.reason().trim());

        return MovementDto.from(movement);
    }

    @Transactional(readOnly = true)
    public PageResponse<MovementDto> listMovements(Long branchId, Long medicineId, MovementType type,
                                                   LocalDate from, LocalDate to, int page, int size) {
        SecurityUtils.assertBranchAccess(branchId);
        Long organizationId = SecurityUtils.currentOrgId();

        Specification<StockMovement> spec = (root, query, cb) ->
                cb.equal(root.get("organization").get("id"), organizationId);
        spec = spec.and((root, query, cb) -> cb.equal(root.get("branch").get("id"), branchId));
        if (medicineId != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("medicine").get("id"), medicineId));
        }
        if (type != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("movementType"), type));
        }
        if (from != null) {
            Instant start = from.atStartOfDay(ZoneOffset.UTC).toInstant();
            spec = spec.and((root, query, cb) -> cb.greaterThanOrEqualTo(root.get("occurredAt"), start));
        }
        if (to != null) {
            Instant end = to.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
            spec = spec.and((root, query, cb) -> cb.lessThan(root.get("occurredAt"), end));
        }

        Pageable pageable = PageRequest.of(pageNumber(page), pageSize(size),
                Sort.by(Sort.Direction.DESC, "occurredAt").and(Sort.by(Sort.Direction.DESC, "id")));
        return PageResponse.from(movementRepository.findAll(spec, pageable), MovementDto::from);
    }

    /**
     * Appends one signed ledger row. Deliberately not annotated: it must join the
     * caller's transaction so the ledger and the quantity change commit together.
     */
    public StockMovement recordMovement(Branch branch, Medicine medicine, MedicineBatch batch,
                                        MovementType type, int quantity, String referenceType,
                                        Long referenceId, String reason, Long performedBy) {
        StockMovement movement = new StockMovement();
        movement.setOrganization(branch.getOrganization());
        movement.setBranch(branch);
        movement.setMedicine(medicine);
        movement.setBatch(batch);
        movement.setMovementType(type);
        movement.setQuantity(quantity);
        movement.setReferenceType(referenceType);
        movement.setReferenceId(referenceId);
        movement.setReason(reason);
        movement.setPerformedBy(performedBy);
        movement.setOccurredAt(Instant.now());
        return movementRepository.save(movement);
    }

    private Branch requireBranch(Long branchId, Long organizationId) {
        Branch branch = branchRepository.findById(branchId)
                .orElseThrow(() -> ApiException.notFound("Branch"));
        if (!branch.getOrganization().getId().equals(organizationId)) {
            throw ApiException.branchDenied();
        }
        return branch;
    }

    private void audit(Long branchId, String action, String entityType, Long entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                principal.getOrganizationId(), branchId, principal.getUserId(), principal.getEmail(),
                action, entityType, entityId == null ? null : entityId.toString(),
                details, CorrelationIdFilter.current(), null));
    }

    private int pageNumber(int page) {
        return Math.max(page, 0);
    }

    private int pageSize(int size) {
        return Math.max(1, Math.min(size, MAX_PAGE_SIZE));
    }
}
