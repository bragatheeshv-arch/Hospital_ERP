package com.medicalerp.pharmacy.dto;

import com.medicalerp.pharmacy.entity.Dispensing;
import com.medicalerp.pharmacy.entity.DispensingItem;
import com.medicalerp.pharmacy.entity.Medicine;
import com.medicalerp.pharmacy.entity.MedicineBatch;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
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

/** Request/response contracts for the pharmacy module. Entities never cross this boundary. */
public final class PharmacyDtos {
    private PharmacyDtos() {}

    public record MedicineRequest(
            @NotBlank @Size(max = 200) String name,
            @Size(max = 200) String genericName,
            @Size(max = 80) String category,
            @Size(max = 200) String manufacturer,
            @Size(max = 60) String form,
            @Size(max = 60) String strength,
            @Min(0) Integer reorderLevel,
            Boolean active
    ) {}

    public record MedicineDto(
            Long id,
            Long organizationId,
            String name,
            String genericName,
            String category,
            String manufacturer,
            String form,
            String strength,
            int reorderLevel,
            boolean active,
            Instant createdAt,
            Instant updatedAt
    ) {
        public static MedicineDto from(Medicine m) {
            return new MedicineDto(
                    m.getId(),
                    m.getOrganization().getId(),
                    m.getName(),
                    m.getGenericName(),
                    m.getCategory(),
                    m.getManufacturer(),
                    m.getForm(),
                    m.getStrength(),
                    m.getReorderLevel(),
                    m.isActive(),
                    m.getCreatedAt(),
                    m.getUpdatedAt()
            );
        }
    }

    public record MedicineBatchRequest(
            @NotNull Long branchId,
            @NotBlank @Size(max = 80) String batchNumber,
            @NotNull @Future LocalDate expiryDate,
            @NotNull @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal purchasePrice,
            @NotNull @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal sellingPrice,
            @NotNull @Min(0) Integer quantityOnHand
    ) {}

    public record MedicineBatchDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long medicineId,
            String medicineName,
            String batchNumber,
            LocalDate expiryDate,
            BigDecimal purchasePrice,
            BigDecimal sellingPrice,
            int quantityOnHand,
            Instant createdAt,
            Instant updatedAt
    ) {
        public static MedicineBatchDto from(MedicineBatch b) {
            return new MedicineBatchDto(
                    b.getId(),
                    b.getOrganization().getId(),
                    b.getBranch().getId(),
                    b.getMedicine().getId(),
                    b.getMedicine().getName(),
                    b.getBatchNumber(),
                    b.getExpiryDate(),
                    b.getPurchasePrice(),
                    b.getSellingPrice(),
                    b.getQuantityOnHand(),
                    b.getCreatedAt(),
                    b.getUpdatedAt()
            );
        }
    }

    public record DispenseItemRequest(
            @NotNull Long medicineId,
            @NotNull Long batchId,
            @NotNull @Positive Integer quantity
    ) {}

    public record DispenseRequest(
            @NotNull Long branchId,
            @NotNull Long prescriptionId,
            @NotNull Long patientId,
            @NotEmpty @Valid List<DispenseItemRequest> items,
            @Size(max = 1000) String notes
    ) {}

    public record DispensingItemDto(
            Long id,
            Long medicineId,
            String medicineName,
            Long batchId,
            String batchNumber,
            int quantity,
            BigDecimal unitPrice,
            BigDecimal lineTotal
    ) {
        public static DispensingItemDto from(DispensingItem item) {
            return new DispensingItemDto(
                    item.getId(),
                    item.getMedicine().getId(),
                    item.getMedicine().getName(),
                    item.getBatch().getId(),
                    item.getBatch().getBatchNumber(),
                    item.getQuantity(),
                    item.getUnitPrice(),
                    item.getLineTotal()
            );
        }
    }

    public record DispensingDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long prescriptionId,
            Long patientId,
            Long pharmacistId,
            Instant dispensedAt,
            BigDecimal totalAmount,
            String notes,
            List<DispensingItemDto> items
    ) {
        public static DispensingDto from(Dispensing d, List<DispensingItemDto> items) {
            return new DispensingDto(
                    d.getId(),
                    d.getOrganization().getId(),
                    d.getBranch().getId(),
                    d.getPrescriptionId(),
                    d.getPatientId(),
                    d.getPharmacistId(),
                    d.getDispensedAt(),
                    d.getTotalAmount(),
                    d.getNotes(),
                    items
            );
        }
    }

    public record LowStockDto(
            Long medicineId,
            String medicineName,
            String genericName,
            int reorderLevel,
            long totalQuantity
    ) {}

    public record ExpiringBatchDto(
            Long batchId,
            Long medicineId,
            String medicineName,
            String batchNumber,
            LocalDate expiryDate,
            long daysToExpiry,
            int quantityOnHand
    ) {}

    public record StockAlertsDto(
            List<LowStockDto> lowStock,
            List<ExpiringBatchDto> expiringBatches
    ) {}
}
