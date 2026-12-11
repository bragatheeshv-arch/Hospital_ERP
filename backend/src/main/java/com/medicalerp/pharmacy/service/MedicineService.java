package com.medicalerp.pharmacy.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.inventory.entity.MovementType;
import com.medicalerp.inventory.service.InventoryService;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.pharmacy.dto.PharmacyDtos.MedicineBatchDto;
import com.medicalerp.pharmacy.dto.PharmacyDtos.MedicineBatchRequest;
import com.medicalerp.pharmacy.dto.PharmacyDtos.MedicineDto;
import com.medicalerp.pharmacy.dto.PharmacyDtos.MedicineRequest;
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

import java.util.List;

/** Medicine catalogue and per-branch batch management. */
@Service
public class MedicineService {

    private static final int MAX_PAGE_SIZE = 100;

    private final MedicineRepository medicineRepository;
    private final MedicineBatchRepository batchRepository;
    private final BranchRepository branchRepository;
    private final OrganizationRepository organizationRepository;
    private final InventoryService inventoryService;
    private final AuditService auditService;

    public MedicineService(MedicineRepository medicineRepository,
                           MedicineBatchRepository batchRepository,
                           BranchRepository branchRepository,
                           OrganizationRepository organizationRepository,
                           InventoryService inventoryService,
                           AuditService auditService) {
        this.medicineRepository = medicineRepository;
        this.batchRepository = batchRepository;
        this.branchRepository = branchRepository;
        this.organizationRepository = organizationRepository;
        this.inventoryService = inventoryService;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<MedicineDto> list(String search, Boolean active, int page, int size) {
        Long organizationId = SecurityUtils.currentOrgId();
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(1, Math.min(size, MAX_PAGE_SIZE)),
                Sort.by(Sort.Direction.ASC, "name"));

        Specification<Medicine> spec = (root, query, cb) ->
                cb.equal(root.get("organization").get("id"), organizationId);
        if (active != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("active"), active));
        }
        if (search != null && !search.isBlank()) {
            String like = "%" + search.trim().toLowerCase() + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("name")), like),
                    cb.like(cb.lower(root.get("genericName")), like),
                    cb.like(cb.lower(root.get("manufacturer")), like)));
        }

        Page<Medicine> result = medicineRepository.findAll(spec, pageable);
        return PageResponse.from(result, MedicineDto::from);
    }

    @Transactional(readOnly = true)
    public MedicineDto get(Long id) {
        return MedicineDto.from(requireMedicine(id, SecurityUtils.currentOrgId()));
    }

    @Transactional
    public MedicineDto create(MedicineRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        String name = request.name().trim();
        if (medicineRepository.existsByOrganizationIdAndNameIgnoreCase(organizationId, name)) {
            throw ApiException.conflict("A medicine named '" + name + "' already exists");
        }

        Medicine medicine = new Medicine();
        medicine.setOrganization(organizationRepository.getReferenceById(organizationId));
        apply(medicine, request);
        medicine = medicineRepository.save(medicine);

        audit(null, "MEDICINE_CREATED", "Medicine", medicine.getId(),
                "Created medicine " + medicine.getName());
        return MedicineDto.from(medicine);
    }

    @Transactional
    public MedicineDto update(Long id, MedicineRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        Medicine medicine = requireMedicine(id, organizationId);
        String name = request.name().trim();
        if (!medicine.getName().equalsIgnoreCase(name)
                && medicineRepository.existsByOrganizationIdAndNameIgnoreCase(organizationId, name)) {
            throw ApiException.conflict("A medicine named '" + name + "' already exists");
        }
        apply(medicine, request);
        medicine = medicineRepository.save(medicine);

        audit(null, "MEDICINE_UPDATED", "Medicine", medicine.getId(),
                "Updated medicine " + medicine.getName());
        return MedicineDto.from(medicine);
    }

    @Transactional(readOnly = true)
    public List<MedicineBatchDto> listBatches(Long medicineId, Long branchId) {
        Long organizationId = SecurityUtils.currentOrgId();
        requireMedicine(medicineId, organizationId);
        Long resolvedBranchId = branchId == null ? SecurityUtils.requireDefaultBranch() : branchId;
        SecurityUtils.assertBranchAccess(resolvedBranchId);

        return batchRepository.findByBranchAndMedicine(resolvedBranchId, medicineId).stream()
                .map(MedicineBatchDto::from)
                .toList();
    }

    @Transactional
    public MedicineBatchDto addBatch(Long medicineId, MedicineBatchRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        SecurityUtils.assertBranchAccess(request.branchId());
        Medicine medicine = requireMedicine(medicineId, organizationId);
        Branch branch = requireBranch(request.branchId(), organizationId);

        String batchNumber = request.batchNumber().trim();
        batchRepository.findByBranch_IdAndMedicine_IdAndBatchNumber(branch.getId(), medicine.getId(), batchNumber)
                .ifPresent(existing -> {
                    throw ApiException.conflict("Batch '" + batchNumber + "' already exists for this medicine at the branch");
                });

        MedicineBatch batch = new MedicineBatch();
        batch.setOrganization(branch.getOrganization());
        batch.setBranch(branch);
        batch.setMedicine(medicine);
        batch.setBatchNumber(batchNumber);
        batch.setExpiryDate(request.expiryDate());
        batch.setPurchasePrice(request.purchasePrice());
        batch.setSellingPrice(request.sellingPrice());
        batch.setQuantityOnHand(request.quantityOnHand());
        batch = batchRepository.save(batch);

        if (request.quantityOnHand() > 0) {
            inventoryService.recordMovement(branch, medicine, batch, MovementType.ADJUSTMENT,
                    request.quantityOnHand(), "MEDICINE_BATCH", batch.getId(),
                    "Opening stock for batch " + batchNumber, SecurityUtils.currentUserId());
        }

        audit(branch.getId(), "MEDICINE_BATCH_CREATED", "MedicineBatch", batch.getId(),
                "Created batch " + batchNumber + " for " + medicine.getName()
                        + " with " + request.quantityOnHand() + " units");
        return MedicineBatchDto.from(batch);
    }

    private void apply(Medicine medicine, MedicineRequest request) {
        medicine.setName(request.name().trim());
        medicine.setGenericName(trimToNull(request.genericName()));
        medicine.setCategory(trimToNull(request.category()));
        medicine.setManufacturer(trimToNull(request.manufacturer()));
        medicine.setForm(trimToNull(request.form()));
        medicine.setStrength(trimToNull(request.strength()));
        medicine.setReorderLevel(request.reorderLevel() == null ? 0 : request.reorderLevel());
        medicine.setActive(request.active() == null || request.active());
    }

    private Medicine requireMedicine(Long id, Long organizationId) {
        return medicineRepository.findByIdAndOrganizationId(id, organizationId)
                .orElseThrow(() -> ApiException.notFound("Medicine"));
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
}
