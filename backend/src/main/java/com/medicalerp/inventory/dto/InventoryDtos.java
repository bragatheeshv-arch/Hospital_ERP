package com.medicalerp.inventory.dto;

import com.medicalerp.inventory.entity.PurchaseOrder;
import com.medicalerp.inventory.entity.PurchaseOrderItem;
import com.medicalerp.inventory.entity.PurchaseOrderStatus;
import com.medicalerp.inventory.entity.StockMovement;
import com.medicalerp.inventory.entity.StockTransfer;
import com.medicalerp.inventory.entity.StockTransferItem;
import com.medicalerp.inventory.entity.Supplier;
import com.medicalerp.inventory.entity.TransferStatus;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** Request/response contracts for suppliers, stock, purchase orders and transfers. */
public final class InventoryDtos {
    private InventoryDtos() {}

    public record SupplierRequest(
            @NotBlank @Size(max = 200) String name,
            @Size(max = 150) String contactPerson,
            @Size(max = 40) String phone,
            @Email @Size(max = 160) String email,
            @Size(max = 400) String address,
            Boolean active
    ) {}

    public record SupplierDto(
            Long id,
            Long organizationId,
            String name,
            String contactPerson,
            String phone,
            String email,
            String address,
            boolean active,
            Instant createdAt,
            Instant updatedAt
    ) {
        public static SupplierDto from(Supplier s) {
            return new SupplierDto(
                    s.getId(),
                    s.getOrganization().getId(),
                    s.getName(),
                    s.getContactPerson(),
                    s.getPhone(),
                    s.getEmail(),
                    s.getAddress(),
                    s.isActive(),
                    s.getCreatedAt(),
                    s.getUpdatedAt()
            );
        }
    }

    public record StockItemDto(
            Long medicineId,
            String name,
            String genericName,
            String category,
            String form,
            String strength,
            int reorderLevel,
            long totalQuantity,
            long batchCount,
            LocalDate earliestExpiry,
            boolean lowStock
    ) {}

    public record AdjustmentRequest(
            @NotNull Long branchId,
            @NotNull Long medicineId,
            Long batchId,
            @NotNull Integer quantityDelta,
            @NotBlank @Size(max = 500) String reason
    ) {}

    public record MovementDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long medicineId,
            String medicineName,
            Long batchId,
            String batchNumber,
            String movementType,
            int quantity,
            String referenceType,
            Long referenceId,
            String reason,
            Long performedBy,
            Instant occurredAt
    ) {
        public static MovementDto from(StockMovement m) {
            return new MovementDto(
                    m.getId(),
                    m.getOrganization().getId(),
                    m.getBranch().getId(),
                    m.getMedicine().getId(),
                    m.getMedicine().getName(),
                    m.getBatch() == null ? null : m.getBatch().getId(),
                    m.getBatch() == null ? null : m.getBatch().getBatchNumber(),
                    m.getMovementType().name(),
                    m.getQuantity(),
                    m.getReferenceType(),
                    m.getReferenceId(),
                    m.getReason(),
                    m.getPerformedBy(),
                    m.getOccurredAt()
            );
        }
    }

    public record PurchaseOrderItemRequest(
            @NotNull Long medicineId,
            @NotNull @Positive Integer quantityOrdered,
            @NotNull @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal unitCost
    ) {}

    public record PurchaseOrderRequest(
            @NotNull Long branchId,
            @NotNull Long supplierId,
            Instant expectedAt,
            @Size(max = 1000) String notes,
            @NotEmpty @Valid List<PurchaseOrderItemRequest> items
    ) {}

    public record PurchaseOrderItemDto(
            Long id,
            Long medicineId,
            String medicineName,
            int quantityOrdered,
            int quantityReceived,
            BigDecimal unitCost
    ) {
        public static PurchaseOrderItemDto from(PurchaseOrderItem item) {
            return new PurchaseOrderItemDto(
                    item.getId(),
                    item.getMedicine().getId(),
                    item.getMedicine().getName(),
                    item.getQuantityOrdered(),
                    item.getQuantityReceived(),
                    item.getUnitCost()
            );
        }
    }

    public record PurchaseOrderDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long supplierId,
            String supplierName,
            String poNumber,
            PurchaseOrderStatus status,
            Instant orderedAt,
            Instant expectedAt,
            Instant receivedAt,
            Long createdBy,
            String notes,
            BigDecimal totalCost,
            List<PurchaseOrderItemDto> items
    ) {
        public static PurchaseOrderDto from(PurchaseOrder po, List<PurchaseOrderItemDto> items) {
            BigDecimal total = items.stream()
                    .map(i -> i.unitCost().multiply(BigDecimal.valueOf(i.quantityOrdered())))
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            return new PurchaseOrderDto(
                    po.getId(),
                    po.getOrganization().getId(),
                    po.getBranch().getId(),
                    po.getSupplier().getId(),
                    po.getSupplier().getName(),
                    po.getPoNumber(),
                    po.getStatus(),
                    po.getOrderedAt(),
                    po.getExpectedAt(),
                    po.getReceivedAt(),
                    po.getCreatedBy(),
                    po.getNotes(),
                    total,
                    items
            );
        }

        /** List projection: header plus aggregate cost, line items omitted. */
        public static PurchaseOrderDto summary(PurchaseOrder po, BigDecimal totalCost) {
            return new PurchaseOrderDto(
                    po.getId(),
                    po.getOrganization().getId(),
                    po.getBranch().getId(),
                    po.getSupplier().getId(),
                    po.getSupplier().getName(),
                    po.getPoNumber(),
                    po.getStatus(),
                    po.getOrderedAt(),
                    po.getExpectedAt(),
                    po.getReceivedAt(),
                    po.getCreatedBy(),
                    po.getNotes(),
                    totalCost,
                    List.of()
            );
        }
    }

    public record ReceiveItemRequest(
            @NotNull Long itemId,
            @NotNull @Positive Integer quantityReceived,
            @Size(max = 80) String batchNumber,
            @Future LocalDate expiryDate
    ) {}

    public record ReceiveRequest(
            @NotEmpty @Valid List<ReceiveItemRequest> items
    ) {}

    public record TransferItemRequest(
            @NotNull Long medicineId,
            Long batchId,
            @NotNull @Positive Integer quantity
    ) {}

    public record TransferRequest(
            @NotNull Long fromBranchId,
            @NotNull Long toBranchId,
            @Size(max = 1000) String notes,
            @NotEmpty @Valid List<TransferItemRequest> items
    ) {}

    public record TransferItemDto(
            Long id,
            Long medicineId,
            String medicineName,
            Long batchId,
            String batchNumber,
            int quantity
    ) {
        public static TransferItemDto from(StockTransferItem item) {
            return new TransferItemDto(
                    item.getId(),
                    item.getMedicine().getId(),
                    item.getMedicine().getName(),
                    item.getBatch() == null ? null : item.getBatch().getId(),
                    item.getBatch() == null ? null : item.getBatch().getBatchNumber(),
                    item.getQuantity()
            );
        }
    }

    public record TransferDto(
            Long id,
            Long organizationId,
            Long fromBranchId,
            Long toBranchId,
            String transferNumber,
            TransferStatus status,
            Long requestedBy,
            Long approvedBy,
            Instant dispatchedAt,
            Instant receivedAt,
            String notes,
            List<TransferItemDto> items
    ) {
        public static TransferDto from(StockTransfer t, List<TransferItemDto> items) {
            return new TransferDto(
                    t.getId(),
                    t.getOrganization().getId(),
                    t.getFromBranch().getId(),
                    t.getToBranch().getId(),
                    t.getTransferNumber(),
                    t.getStatus(),
                    t.getRequestedBy(),
                    t.getApprovedBy(),
                    t.getDispatchedAt(),
                    t.getReceivedAt(),
                    t.getNotes(),
                    items
            );
        }
    }

    public record TransferRejectRequest(
            @Size(max = 500) String reason
    ) {}
}
