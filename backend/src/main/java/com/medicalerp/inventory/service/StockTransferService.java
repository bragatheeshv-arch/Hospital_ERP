package com.medicalerp.inventory.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.inventory.dto.InventoryDtos.TransferDto;
import com.medicalerp.inventory.dto.InventoryDtos.TransferItemDto;
import com.medicalerp.inventory.dto.InventoryDtos.TransferItemRequest;
import com.medicalerp.inventory.dto.InventoryDtos.TransferRejectRequest;
import com.medicalerp.inventory.dto.InventoryDtos.TransferRequest;
import com.medicalerp.inventory.entity.MovementType;
import com.medicalerp.inventory.entity.StockTransfer;
import com.medicalerp.inventory.entity.StockTransferItem;
import com.medicalerp.inventory.entity.TransferStatus;
import com.medicalerp.inventory.repository.StockTransferItemRepository;
import com.medicalerp.inventory.repository.StockTransferRepository;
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
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Inter-branch transfers. The source branch dispatches (stock leaves and
 * TRANSFER_OUT is written); the destination approves and receives (stock
 * arrives in a same-numbered batch and TRANSFER_IN is written).
 */
@Service
public class StockTransferService {

    private static final int MAX_PAGE_SIZE = 100;

    private final StockTransferRepository transferRepository;
    private final StockTransferItemRepository itemRepository;
    private final MedicineRepository medicineRepository;
    private final MedicineBatchRepository batchRepository;
    private final BranchRepository branchRepository;
    private final InventoryService inventoryService;
    private final AuditService auditService;

    public StockTransferService(StockTransferRepository transferRepository,
                                StockTransferItemRepository itemRepository,
                                MedicineRepository medicineRepository,
                                MedicineBatchRepository batchRepository,
                                BranchRepository branchRepository,
                                InventoryService inventoryService,
                                AuditService auditService) {
        this.transferRepository = transferRepository;
        this.itemRepository = itemRepository;
        this.medicineRepository = medicineRepository;
        this.batchRepository = batchRepository;
        this.branchRepository = branchRepository;
        this.inventoryService = inventoryService;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<TransferDto> list(Long branchId, TransferStatus status, int page, int size) {
        Long organizationId = SecurityUtils.currentOrgId();
        UserPrincipal principal = SecurityUtils.currentPrincipal();

        Specification<StockTransfer> spec = (root, query, cb) ->
                cb.equal(root.get("organization").get("id"), organizationId);
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.equal(root.get("fromBranch").get("id"), branchId),
                    cb.equal(root.get("toBranch").get("id"), branchId)));
        } else if (!principal.getRoleCodes().contains("SUPER_ADMIN")) {
            Set<Long> branchIds = principal.getBranchIds();
            if (branchIds.isEmpty()) {
                throw ApiException.denied("No branch assigned to your account");
            }
            spec = spec.and((root, query, cb) -> cb.or(
                    root.get("fromBranch").get("id").in(branchIds),
                    root.get("toBranch").get("id").in(branchIds)));
        }
        if (status != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("status"), status));
        }

        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.max(1, Math.min(size, MAX_PAGE_SIZE)),
                Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by(Sort.Direction.DESC, "id")));
        Page<StockTransfer> result = transferRepository.findAll(spec, pageable);
        return PageResponse.from(result, transfer -> TransferDto.from(transfer, List.of()));
    }

    @Transactional(readOnly = true)
    public TransferDto get(Long id) {
        Long organizationId = SecurityUtils.currentOrgId();
        StockTransfer transfer = transferRepository.findByIdAndOrganizationId(id, organizationId)
                .orElseThrow(() -> ApiException.notFound("Stock transfer"));
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (!principal.canAccessBranch(transfer.getFromBranch().getId())
                && !principal.canAccessBranch(transfer.getToBranch().getId())) {
            throw ApiException.branchDenied();
        }
        return toDto(transfer);
    }

    @Transactional
    public TransferDto create(TransferRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        SecurityUtils.assertBranchAccess(request.fromBranchId());
        Branch from = requireBranch(request.fromBranchId(), organizationId);
        Branch to = requireBranch(request.toBranchId(), organizationId);
        if (from.getId().equals(to.getId())) {
            throw ApiException.badRequest("Source and destination branches must differ");
        }

        StockTransfer transfer = new StockTransfer();
        transfer.setOrganization(from.getOrganization());
        transfer.setFromBranch(from);
        transfer.setToBranch(to);
        transfer.setTransferNumber(nextNumber(organizationId));
        transfer.setStatus(TransferStatus.REQUESTED);
        transfer.setRequestedBy(SecurityUtils.currentUserId());
        transfer.setNotes(trimToNull(request.notes()));
        transfer = transferRepository.save(transfer);

        List<TransferItemDto> items = new ArrayList<>();
        for (TransferItemRequest line : request.items()) {
            Medicine medicine = medicineRepository.findByIdAndOrganizationId(line.medicineId(), organizationId)
                    .orElseThrow(() -> ApiException.notFound("Medicine"));

            MedicineBatch batch = null;
            if (line.batchId() != null) {
                batch = batchRepository.findById(line.batchId())
                        .orElseThrow(() -> ApiException.notFound("Medicine batch"));
                if (!batch.getBranch().getId().equals(from.getId())) {
                    throw ApiException.badRequest("Batch " + batch.getBatchNumber()
                            + " does not belong to the source branch");
                }
                if (!batch.getMedicine().getId().equals(medicine.getId())) {
                    throw ApiException.badRequest("Batch " + batch.getBatchNumber()
                            + " does not contain the requested medicine");
                }
            }

            StockTransferItem item = new StockTransferItem();
            item.setStockTransfer(transfer);
            item.setMedicine(medicine);
            item.setBatch(batch);
            item.setQuantity(line.quantity());
            item = itemRepository.save(item);
            items.add(TransferItemDto.from(item));
        }

        audit(from.getId(), AuditActions.STOCK_TRANSFER_CREATED, "StockTransfer", transfer.getId(),
                "Created transfer " + transfer.getTransferNumber() + " from " + from.getCode()
                        + " to " + to.getCode() + " with " + items.size() + " line(s)");
        return TransferDto.from(transfer, items);
    }

    @Transactional
    public TransferDto approve(Long id) {
        StockTransfer transfer = requireTransferForUpdate(id);
        SecurityUtils.assertBranchAccess(transfer.getToBranch().getId());
        if (transfer.getStatus() != TransferStatus.REQUESTED) {
            throw ApiException.conflict("Transfer cannot be approved from status " + transfer.getStatus());
        }

        transfer.setStatus(TransferStatus.APPROVED);
        transfer.setApprovedBy(SecurityUtils.currentUserId());
        transferRepository.save(transfer);

        audit(transfer.getToBranch().getId(), AuditActions.STOCK_TRANSFER_STATUS_CHANGED, "StockTransfer",
                transfer.getId(), "Transfer " + transfer.getTransferNumber() + " approved");
        return toDto(transfer);
    }

    @Transactional
    public TransferDto dispatch(Long id) {
        StockTransfer transfer = requireTransferForUpdate(id);
        SecurityUtils.assertBranchAccess(transfer.getFromBranch().getId());
        if (transfer.getStatus() != TransferStatus.APPROVED) {
            throw ApiException.conflict("Transfer cannot be dispatched from status " + transfer.getStatus());
        }

        Branch from = transfer.getFromBranch();
        Long userId = SecurityUtils.currentUserId();
        LocalDate today = LocalDate.now();
        List<StockTransferItem> items = itemRepository.findByStockTransferIdOrderByIdAsc(transfer.getId());

        for (StockTransferItem item : items) {
            MedicineBatch batch;
            if (item.getBatch() != null) {
                batch = batchRepository.findByIdForUpdate(item.getBatch().getId())
                        .orElseThrow(() -> ApiException.notFound("Medicine batch"));
                if (!batch.getBranch().getId().equals(from.getId())) {
                    throw ApiException.badRequest("Batch " + batch.getBatchNumber()
                            + " does not belong to the source branch");
                }
                if (!batch.getMedicine().getId().equals(item.getMedicine().getId())) {
                    throw ApiException.badRequest("Batch " + batch.getBatchNumber()
                            + " does not contain the requested medicine");
                }
            } else {
                batch = selectDispatchBatch(from.getId(), item.getMedicine(), item.getQuantity(), today);
                batch = batchRepository.findByIdForUpdate(batch.getId())
                        .orElseThrow(() -> ApiException.notFound("Medicine batch"));
            }

            if (!batch.getExpiryDate().isAfter(today)) {
                throw ApiException.badRequest("Batch " + batch.getBatchNumber()
                        + " expired on " + batch.getExpiryDate() + " and cannot be transferred");
            }
            if (batch.getQuantityOnHand() < item.getQuantity()) {
                throw new ApiException(ErrorCode.INSUFFICIENT_STOCK,
                        org.springframework.http.HttpStatus.CONFLICT,
                        "Insufficient stock for " + item.getMedicine().getName() + " batch "
                                + batch.getBatchNumber() + ": requested " + item.getQuantity()
                                + ", available " + batch.getQuantityOnHand());
            }

            batch.setQuantityOnHand(batch.getQuantityOnHand() - item.getQuantity());
            batchRepository.save(batch);

            item.setBatch(batch);
            itemRepository.save(item);

            inventoryService.recordMovement(from, item.getMedicine(), batch, MovementType.TRANSFER_OUT,
                    -item.getQuantity(), "STOCK_TRANSFER", transfer.getId(),
                    "Transfer " + transfer.getTransferNumber() + " dispatched", userId);
        }

        transfer.setStatus(TransferStatus.DISPATCHED);
        transfer.setDispatchedAt(Instant.now());
        transferRepository.save(transfer);

        audit(from.getId(), AuditActions.STOCK_TRANSFER_STATUS_CHANGED, "StockTransfer", transfer.getId(),
                "Transfer " + transfer.getTransferNumber() + " dispatched to "
                        + transfer.getToBranch().getCode());
        return toDto(transfer);
    }

    @Transactional
    public TransferDto receive(Long id) {
        StockTransfer transfer = requireTransferForUpdate(id);
        SecurityUtils.assertBranchAccess(transfer.getToBranch().getId());
        if (transfer.getStatus() != TransferStatus.DISPATCHED) {
            throw ApiException.conflict("Transfer cannot be received from status " + transfer.getStatus());
        }

        Branch to = transfer.getToBranch();
        Long userId = SecurityUtils.currentUserId();
        List<StockTransferItem> items = itemRepository.findByStockTransferIdOrderByIdAsc(transfer.getId());

        for (StockTransferItem item : items) {
            if (item.getBatch() == null) {
                throw ApiException.conflict("Transfer line " + item.getId() + " has no dispatched batch");
            }
            MedicineBatch source = batchRepository.findById(item.getBatch().getId())
                    .orElseThrow(() -> ApiException.notFound("Medicine batch"));

            MedicineBatch destination = batchRepository
                    .findByBranch_IdAndMedicine_IdAndBatchNumber(to.getId(), item.getMedicine().getId(),
                            source.getBatchNumber())
                    .map(existing -> batchRepository.findByIdForUpdate(existing.getId())
                            .orElseThrow(() -> ApiException.notFound("Medicine batch")))
                    .orElseGet(() -> newDestinationBatch(transfer, item, source));

            destination.setQuantityOnHand(destination.getQuantityOnHand() + item.getQuantity());
            batchRepository.save(destination);

            inventoryService.recordMovement(to, item.getMedicine(), destination, MovementType.TRANSFER_IN,
                    item.getQuantity(), "STOCK_TRANSFER", transfer.getId(),
                    "Transfer " + transfer.getTransferNumber() + " received", userId);
        }

        transfer.setStatus(TransferStatus.RECEIVED);
        transfer.setReceivedAt(Instant.now());
        transferRepository.save(transfer);

        audit(to.getId(), AuditActions.STOCK_TRANSFER_STATUS_CHANGED, "StockTransfer", transfer.getId(),
                "Transfer " + transfer.getTransferNumber() + " received");
        return toDto(transfer);
    }

    @Transactional
    public TransferDto reject(Long id, TransferRejectRequest request) {
        StockTransfer transfer = requireTransferForUpdate(id);
        SecurityUtils.assertBranchAccess(transfer.getToBranch().getId());
        if (transfer.getStatus() != TransferStatus.REQUESTED
                && transfer.getStatus() != TransferStatus.APPROVED) {
            throw ApiException.conflict("Transfer cannot be rejected from status " + transfer.getStatus());
        }

        transfer.setStatus(TransferStatus.REJECTED);
        if (request != null && request.reason() != null && !request.reason().isBlank()) {
            String note = "Rejected: " + request.reason().trim();
            String existing = transfer.getNotes();
            String combined = existing == null || existing.isBlank() ? note : existing + " | " + note;
            transfer.setNotes(combined.length() <= 1000 ? combined : combined.substring(0, 1000));
        }
        transferRepository.save(transfer);

        audit(transfer.getToBranch().getId(), AuditActions.STOCK_TRANSFER_STATUS_CHANGED, "StockTransfer",
                transfer.getId(), "Transfer " + transfer.getTransferNumber() + " rejected");
        return toDto(transfer);
    }

    private MedicineBatch selectDispatchBatch(Long branchId, Medicine medicine, int quantity, LocalDate today) {
        List<MedicineBatch> candidates = batchRepository.findByBranchAndMedicine(branchId, medicine.getId());
        int available = candidates.stream()
                .filter(batch -> batch.getExpiryDate().isAfter(today))
                .mapToInt(MedicineBatch::getQuantityOnHand)
                .sum();
        return candidates.stream()
                .filter(batch -> batch.getExpiryDate().isAfter(today))
                .filter(batch -> batch.getQuantityOnHand() >= quantity)
                .findFirst()
                .orElseThrow(() -> new ApiException(ErrorCode.INSUFFICIENT_STOCK,
                        org.springframework.http.HttpStatus.CONFLICT,
                        "Insufficient stock for " + medicine.getName()
                                + ": requested " + quantity + " from a single batch, available " + available));
    }

    private MedicineBatch newDestinationBatch(StockTransfer transfer, StockTransferItem item, MedicineBatch source) {
        MedicineBatch batch = new MedicineBatch();
        batch.setOrganization(transfer.getOrganization());
        batch.setBranch(transfer.getToBranch());
        batch.setMedicine(item.getMedicine());
        batch.setBatchNumber(source.getBatchNumber());
        batch.setExpiryDate(source.getExpiryDate());
        batch.setPurchasePrice(source.getPurchasePrice());
        batch.setSellingPrice(source.getSellingPrice());
        batch.setQuantityOnHand(0);
        return batchRepository.save(batch);
    }

    private TransferDto toDto(StockTransfer transfer) {
        List<TransferItemDto> items = itemRepository
                .findByStockTransferIdOrderByIdAsc(transfer.getId()).stream()
                .map(TransferItemDto::from)
                .toList();
        return TransferDto.from(transfer, items);
    }

    private StockTransfer requireTransferForUpdate(Long id) {
        StockTransfer transfer = transferRepository.findByIdForUpdate(id)
                .orElseThrow(() -> ApiException.notFound("Stock transfer"));
        if (!transfer.getOrganization().getId().equals(SecurityUtils.currentOrgId())) {
            throw ApiException.notFound("Stock transfer");
        }
        return transfer;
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
        long sequence = transferRepository.countByOrganizationId(organizationId) + 1;
        String candidate = String.format("TR-%05d", sequence);
        while (transferRepository.existsByOrganizationIdAndTransferNumber(organizationId, candidate)) {
            sequence++;
            candidate = String.format("TR-%05d", sequence);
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
