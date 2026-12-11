package com.medicalerp.consultation.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** Request/response contracts for the consultation module. */
public final class ConsultationDtos {
    private ConsultationDtos() {}

    public record DiagnosisInput(
            @Size(max = 40) String code,
            @NotBlank @Size(max = 500) String description,
            boolean primary
    ) {}

    public record CreateConsultationRequest(
            @NotNull @Positive Long patientId,
            @NotNull @Positive Long branchId,
            @Positive Long appointmentId,
            @Positive Long doctorId,
            @Size(max = 2000) String symptoms,
            @Size(max = 4000) String clinicalNotes,
            @Size(max = 2000) String diagnosisSummary,
            LocalDate followUpDate,
            @Size(max = 20) List<@Valid DiagnosisInput> diagnoses
    ) {}

    public record UpdateConsultationRequest(
            @Size(max = 2000) String symptoms,
            @Size(max = 4000) String clinicalNotes,
            @Size(max = 2000) String diagnosisSummary,
            LocalDate followUpDate,
            @Size(max = 20) List<@Valid DiagnosisInput> diagnoses
    ) {}

    public record AmendConsultationRequest(
            @NotBlank @Size(max = 1000) String amendmentReason
    ) {}

    public record DiagnosisDto(
            Long id,
            String code,
            String description,
            boolean primary
    ) {}

    public record ConsultationDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long patientId,
            Long doctorId,
            Long appointmentId,
            String status,
            String symptoms,
            String clinicalNotes,
            String diagnosisSummary,
            LocalDate followUpDate,
            Instant finalizedAt,
            Long finalizedBy,
            String amendmentReason,
            Long amendedFromId,
            List<DiagnosisDto> diagnoses,
            Instant createdAt,
            Instant updatedAt
    ) {}

    public record AmendConsultationResponse(
            Long originalId,
            ConsultationDto consultation
    ) {}
}
