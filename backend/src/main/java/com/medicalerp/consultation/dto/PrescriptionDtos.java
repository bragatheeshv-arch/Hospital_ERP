package com.medicalerp.consultation.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;

/** Request/response contracts for prescriptions and their medicine lines. */
public final class PrescriptionDtos {
    private PrescriptionDtos() {}

    public record PrescriptionItemInput(
            @NotBlank @Size(max = 200) String medicineName,
            @Size(max = 100) String dosage,
            @Size(max = 100) String frequency,
            @Positive Integer durationDays,
            @PositiveOrZero Integer quantity,
            @Size(max = 500) String instructions
    ) {}

    public record CreatePrescriptionRequest(
            @Size(max = 2000) String notes,
            @NotEmpty @Size(max = 50) List<@Valid PrescriptionItemInput> items
    ) {}

    public record UpdatePrescriptionRequest(
            @Size(max = 2000) String notes,
            @NotEmpty @Size(max = 50) List<@Valid PrescriptionItemInput> items
    ) {}

    public record CancelPrescriptionRequest(
            @NotBlank @Size(max = 1000) String reason
    ) {}

    public record PrescriptionItemDto(
            Long id,
            String medicineName,
            String dosage,
            String frequency,
            Integer durationDays,
            Integer quantity,
            String instructions
    ) {}

    public record PrescriptionDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long consultationId,
            Long patientId,
            Long doctorId,
            String status,
            Instant issuedAt,
            String notes,
            List<PrescriptionItemDto> items,
            Instant createdAt,
            Instant updatedAt
    ) {}
}
