package com.medicalerp.inventory.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.inventory.dto.InventoryDtos.PurchaseOrderDto;
import com.medicalerp.inventory.dto.InventoryDtos.PurchaseOrderItemDto;
import com.medicalerp.inventory.dto.InventoryDtos.PurchaseOrderRequest;
import com.medicalerp.inventory.dto.InventoryDtos.ReceiveItemRequest;
import com.medicalerp.inventory.dto.InventoryDtos.ReceiveRequest;
import com.medicalerp.inventory.entity.MovementType;
import com.medicalerp.inventory.entity.PurchaseOrder;
import com.medicalerp.inventory.entity.PurchaseOrderItem;
import com.medicalerp.inventory.entity.PurchaseOrderStatus;
import com.medicalerp.inventory.entity.Supplier;
import com.medicalerp.inventory.repository.PurchaseOrderItemRepository;
import com.medicalerp.inventory.repository.PurchaseOrderRepository;
import com.medicalerp.inventory.repository.SupplierRepository;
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

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** Purchase order lifecycle: draft, approve, then receive into batches + ledger. */
@Service
public class PurchaseOrderService {

    private static final int MAX_PAGE_SIZE = 100;
    private static final BigDecimal MARKUP = new BigDecimal("1.30");

    private final PurchaseOrderRepository purchaseOrderRepository;
    private final PurchaseOrderItemRepository itemRepository;
    private final SupplierRepository supplierRepository;
    private final MedicineRepository medicineRepository;
    private final MedicineBatchRepository batchRepository;
    private final BranchRepository branchRepository;
    private final InventoryService inventoryService;
    private final AuditService auditService;

    public PurchaseOrderService(PurchaseOrderRepository purchaseOrderRepository,
                                PurchaseOrderItemRepository itemRepository,
                                SupplierRepository supplierRepository,
                                MedicineRepository medicineRepository,
                                MedicineBatchRepository batchRepository,
                                BranchRepository branchRepository,
                                InventoryService inventoryService,
                                AuditService auditService) {
        this.purchaseOrderRepository = purchaseOrderRepository;
        this.itemRepository = itemRepository;
        this.supplierRepository = supplierRepository;
        this.medicineRepository = medicineRepository;
        this.batchRepository = batchRepository;
        this.branchRepository = branchRepository;
        this.inventoryService = inventoryService;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<PurchaseOrderDto> list(Long branchId, PurchaseOrderStatus status, int page, int size) {
        Long organizationId = SecurityUtils.currentOrgId();
        UserPrincipal principal = SecurityUtils.currentPrincipal();

        Specification<PurchaseOrder> spec = (root, query, cb) ->
                cb.equal(root.get("organization").get("id"), organizationId);
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
            spec = spec.and((root, query, cb) -> cb.equal(root.get("branch").get("id"), branchId));
        } else if (!principal.getRoleCodes().contains("SUPER_ADMIN")) {
            Set<Long> branchIds = principal.getBranchIds();
            if (branchIds.isEmpty()) {
                throw ApiException.denied("No branch assigned to your account");
            }
            spec = spec.and((root, query, cb) -> root.get("branch").get("id").in(branchIds));
        }
        if (status != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("status"), status));
        }

        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(1, Math.min(size, MAX_PAGE_SIZE)),
                Sort.by(Sort.Direction.DESC, "orderedAt").and(Sort.by(Sort.Direction.DESC, "id")));
        Page<PurchaseOrder> result = purchaseOrderRepository.findAll(spec, pageable);

        List<Long> ids = result.getContent().stream().map(PurchaseOrder::getId).toList();
        Map<Long, BigDecimal> costs = ids.isEmpty()
                ? Map.of()
                : itemRepository.totalCostByOrder(ids).stream()
                .collect(Collectors.toMap(
                        PurchaseOrderItemRepository.PurchaseOrderCost::getPurchaseOrderId,
                        row -> row.getTotalCost() == null ? BigDecimal.ZERO : row.getTotalCost()));

        return PageResponse.from(result, order -> PurchaseOrderDto.summary(
                order, costs.getOrDefault(order.getId(), BigDecimal.ZERO)));
    }

    @Transactional(readOnly = true)
    public PurchaseOrderDto get(Long id) {
        Long organizationId = SecurityUtils.currentOrgId();
        PurchaseOrder order = purchaseOrderRepository.findByIdAndOrganizationId(id, organizationId)
                .orElseThrow(() -> ApiException.notFound("Purchase order"));
        SecurityUtils.assertBranchAccess(order.getBranch().getId());
        return toDto(order);
    }

    @Transactional
    public PurchaseOrderDto create(PurchaseOrderRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        SecurityUtils.assertBranchAccess(request.branchId());
        Branch branch = requireBranch(request.branchId(), organizationId);

        Supplier supplier = supplierRepository.findByIdAndOrganizationId(request.supplierId(), organizationId)
                .orElseThrow(() -> ApiException.notFound("Supplier"));
        if (!supplier.isActive()) {
            throw ApiException.badRequest("Supplier '" + supplier.getName() + "' is inactive");
        }

        PurchaseOrder order = new PurchaseOrder();
        order.setOrganization(branch.getOrganization());
        order.setBranch(branch);
        order.setSupplier(supplier);
        order.setPoNumber(nextNumber(organizationId));
        order.setStatus(PurchaseOrderStatus.DRAFT);
        order.setOrderedAt(Instant.now());
        order.setExpectedAt(request.expectedAt());
        order.setCreatedBy(SecurityUtils.currentUserId());
        order.setNotes(trimToNull(request.notes()));
        order = purchaseOrderRepository.save(order);

        List<PurchaseOrderItemDto> items = new ArrayList<>();
        for (var line : request.items()) {
            Medicine medicine = medicineRepository.findByIdAndOrganizationId(line.medicineId(), organizationId)
                    .orElseThrow(() -> ApiException.notFound("Medicine"));
            PurchaseOrderItem item = new PurchaseOrderItem();
            item.setPurchaseOrder(order);
            item.setMedicine(medicine);
            item.setQuantityOrdered(line.quantityOrdered());
            item.setQuantityReceived(0);
            item.setUnitCost(line.unitCost());
            item = itemRepository.save(item);
            items.add(PurchaseOrderItemDto.from(item));
        }

        audit(branch.getId(), AuditActions.PURCHASE_ORDER_CREATED, "PurchaseOrder", order.getId(),
                "Created PO " + order.getPoNumber() + " with " + items.size() + " line(s)");
        return PurchaseOrderDto.from(order, items);
    }

    @Transactional
    public PurchaseOrderDto approve(Long id) {
        Long organizationId = SecurityUtils.currentOrgId();
        PurchaseOrder order = requireOrderForUpdate(id, organizationId);
        SecurityUtils.assertBranchAccess(order.getBranch().getId());

        if (order.getStatus() != PurchaseOrderStatus.DRAFT
                && order.getStatus() != PurchaseOrderStatus.SUBMITTED) {
            throw ApiException.conflict("Purchase order cannot be approved from status " + order.getStatus());
        }
        order.setStatus(PurchaseOrderStatus.APPROVED);
        purchaseOrderRepository.save(order);

        audit(order.getBranch().getId(), "PURCHASE_ORDER_APPROVED", "PurchaseOrder", order.getId(),
                "Approved PO " + order.getPoNumber());
        return toDto(order);
    }

    @Transactional
    public PurchaseOrderDto receive(Long id, ReceiveRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        PurchaseOrder order = requireOrderForUpdate(id, organizationId);
        SecurityUtils.assertBranchAccess(order.getBranch().getId());

        if (order.getStatus() != PurchaseOrderStatus.APPROVED) {
            throw ApiException.conflict("Purchase order must be APPROVED before receiving; current status "
                    + order.getStatus());
        }

        Branch branch = order.getBranch();
        Long userId = SecurityUtils.currentUserId();
        LocalDate today = LocalDate.now();
        int receivedNow = 0;

        for (ReceiveItemRequest line : request.items()) {
            PurchaseOrderItem item = itemRepository.findByIdAndPurchaseOrderId(line.itemId(), order.getId())
                    .orElseThrow(() -> ApiException.notFound("Purchase order item"));

            int remaining = item.getQuantityOrdered() - item.getQuantityReceived();
            if (line.quantityReceived() > remaining) {
                throw ApiException.badRequest("Cannot receive " + line.quantityReceived() + " of "
                        + item.getMedicine().getName() + "; only " + remaining + " outstanding");
            }

            String batchNumber = line.batchNumber() == null || line.batchNumber().isBlank()
                    ? order.getPoNumber() + "-" + item.getId()
                    : line.batchNumber().trim();
            LocalDate expiryDate = line.expiryDate() == null ? today.plusYears(2) : line.expiryDate();

            MedicineBatch batch = batchRepository
                    .findByBranch_IdAndMedicine_IdAndBatchNumber(branch.getId(), item.getMedicine().getId(), batchNumber)
                    .map(existing -> batchRepository.findByIdForUpdate(existing.getId())
                            .orElseThrow(() -> ApiException.notFound("Medicine batch")))
                    .orElseGet(() -> newBatch(order, item, batchNumber, expiryDate));

            if (!batch.getExpiryDate().isAfter(today)) {
                throw ApiException.badRequest("Batch " + batch.getBatchNumber()
                        + " expired on " + batch.getExpiryDate() + " and cannot receive stock");
            }

            batch.setQuantityOnHand(batch.getQuantityOnHand() + line.quantityReceived());
            batchRepository.save(batch);

            item.setQuantityReceived(item.getQuantityReceived() + line.quantityReceived());
            itemRepository.save(item);

            inventoryService.recordMovement(branch, item.getMedicine(), batch, MovementType.PURCHASE_RECEIPT,
                    line.quantityReceived(), "PURCHASE_ORDER", order.getId(),
                    "Received against PO " + order.getPoNumber(), userId);

            receivedNow += line.quantityReceived();
        }

        List<PurchaseOrderItem> refreshed = itemRepository.findByPurchaseOrderIdOrderByIdAsc(order.getId());
        boolean fullyReceived = refreshed.stream()
                .allMatch(item -> item.getQuantityReceived() >= item.getQuantityOrdered());
        if (fullyReceived) {
            order.setStatus(PurchaseOrderStatus.RECEIVED);
            order.setReceivedAt(Instant.now());
            purchaseOrderRepository.save(order);
        }

        audit(branch.getId(), AuditActions.PURCHASE_ORDER_RECEIVED, "PurchaseOrder", order.getId(),
                "Received " + receivedNow + " unit(s) against PO " + order.getPoNumber()
                        + (fullyReceived ? " (complete)" : " (partial)"));

        return PurchaseOrderDto.from(order, refreshed.stream().map(PurchaseOrderItemDto::from).toList());
    }

    private MedicineBatch newBatch(PurchaseOrder order, PurchaseOrderItem item,
                                   String batchNumber, LocalDate expiryDate) {
        MedicineBatch batch = new MedicineBatch();
        batch.setOrganization(order.getOrganization());
        batch.setBranch(order.getBranch());
        batch.setMedicine(item.getMedicine());
        batch.setBatchNumber(batchNumber);
        batch.setExpiryDate(expiryDate);
        batch.setPurchasePrice(item.getUnitCost());
        batch.setSellingPrice(item.getUnitCost().multiply(MARKUP).setScale(2, RoundingMode.HALF_UP));
        batch.setQuantityOnHand(0);
        return batchRepository.save(batch);
    }

    private PurchaseOrderDto toDto(PurchaseOrder order) {
        List<PurchaseOrderItemDto> items = itemRepository
                .findByPurchaseOrderIdOrderByIdAsc(order.getId()).stream()
                .map(PurchaseOrderItemDto::from)
                .toList();
        return PurchaseOrderDto.from(order, items);
    }

    private PurchaseOrder requireOrderForUpdate(Long id, Long organizationId) {
        PurchaseOrder order = purchaseOrderRepository.findByIdForUpdate(id)
                .orElseThrow(() -> ApiException.notFound("Purchase order"));
        if (!order.getOrganization().getId().equals(organizationId)) {
            throw ApiException.notFound("Purchase order");
        }
        return order;
    }

    private Branch requireBranch(Long branchId, Long organizationId) {
        Branch branch = branchRepository.findById(branchId)
                .orElseThrow(() -> ApiException.notFound("Branch"));
        if (!branch.getOrganization().getId().equals(organizationId)) {
            throw ApiException.branchDenied();
        }
        return branch;
    }

    private String nextNumber(Long organizationId) {
        long sequence = purchaseOrderRepository.countByOrganizationId(organizationId) + 1;
        String candidate = String.format("PO-%05d", sequence);
        while (purchaseOrderRepository.existsByOrganizationIdAndPoNumber(organizationId, candidate)) {
            sequence++;
            candidate = String.format("PO-%05d", sequence);
        }
        return candidate;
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
