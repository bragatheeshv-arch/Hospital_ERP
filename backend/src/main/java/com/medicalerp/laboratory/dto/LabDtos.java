package com.medicalerp.laboratory.dto;

import com.medicalerp.laboratory.entity.LabItemFlag;
import com.medicalerp.laboratory.entity.LabStatus;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/** Request and response payloads for the laboratory module. */
public final class LabDtos {

    private LabDtos() {}

    // ---- catalog ---------------------------------------------------------

    public record LabTestDto(
            Long id,
            Long organizationId,
            Long branchId,
            String code,
            String name,
            String category,
            String unit,
            String referenceRange,
            BigDecimal price,
            boolean active,
            Instant createdAt,
            Instant updatedAt
    ) {}

    public record LabTestRequest(
            @NotBlank @Size(max = 40) String code,
            @NotBlank @Size(max = 200) String name,
            @NotBlank @Size(max = 80) String category,
            @Size(max = 40) String unit,
            @Size(max = 120) String referenceRange,
            @NotNull @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal price,
            Long branchId,
            Boolean active
    ) {}

    public record LabTestStatusRequest(@NotNull Boolean active) {}

    // ---- requests --------------------------------------------------------

    public record LabRequestCreateRequest(
            @NotNull Long branchId,
            @NotNull Long patientId,
            @NotNull Long doctorId,
            Long consultationId,
            @NotEmpty @Size(max = 40) List<@NotNull Long> testIds,
            @Size(max = 1000) String notes
    ) {}

    public record AssignTechnicianRequest(@NotNull Long technicianId) {}

    public record LabResultLineRequest(
            @NotNull Long itemId,
            @NotBlank @Size(max = 200) String resultValue,
            @Size(max = 40) String resultUnit,
            @Size(max = 120) String referenceRange,
            LabItemFlag flag
    ) {}

    public record LabResultsRequest(
            @NotEmpty @Size(max = 100) List<@Valid LabResultLineRequest> items
    ) {}

    public record CancelLabRequestRequest(
            @NotBlank @Size(max = 500) String reason
    ) {}

    // ---- responses -------------------------------------------------------

    public record LabRequestItemDto(
            Long id,
            Long labTestId,
            String testCode,
            String testName,
            LabStatus status,
            String resultValue,
            String resultUnit,
            String referenceRange,
            Long resultEnteredBy,
            Instant resultEnteredAt,
            LabItemFlag flag
    ) {}

    public record LabResultAttachmentDto(
            Long id,
            Long labRequestId,
            Long documentId,
            String fileName,
            String contentType,
            String storageKey,
            Long uploadedBy,
            Instant uploadedAt
    ) {}

    public record LabRequestDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long patientId,
            Long doctorId,
            Long consultationId,
            String requestNumber,
            LabStatus status,
            Long assignedTechnicianId,
            Instant requestedAt,
            Instant sampleCollectedAt,
            Instant completedAt,
            Instant verifiedAt,
            Long verifiedBy,
            Instant releasedAt,
            Long releasedBy,
            String notes,
            Instant createdAt,
            Instant updatedAt,
            List<LabRequestItemDto> items,
            List<LabResultAttachmentDto> attachments
    ) {}

    public record LabRequestSummaryDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long patientId,
            Long doctorId,
            Long consultationId,
            String requestNumber,
            LabStatus status,
            Long assignedTechnicianId,
            Instant requestedAt,
            Instant sampleCollectedAt,
            Instant completedAt,
            Instant verifiedAt,
            Instant releasedAt,
            String notes
    ) {}
}
