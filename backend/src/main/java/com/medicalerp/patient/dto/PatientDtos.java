package com.medicalerp.patient.dto;

import com.medicalerp.appointment.dto.AppointmentDtos;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** Request/response payloads for the patient registry. */
public final class PatientDtos {

    private PatientDtos() {}

    public record IdentifierRequest(
            @NotBlank @Size(max = 40) String identifierType,
            @NotBlank @Size(max = 80) String identifierValue) {}

    public record PatientCreateRequest(
            @NotNull Long branchId,
            @NotBlank @Size(max = 200) String fullName,
            @Past LocalDate dateOfBirth,
            @Size(max = 20) String gender,
            @Size(max = 40) String phone,
            @Email @Size(max = 160) String email,
            @Size(max = 400) String address,
            @Size(max = 150) String emergencyContactName,
            @Size(max = 40) String emergencyContactPhone,
            @Size(max = 5) String bloodGroup,
            @Size(max = 1000) String allergies,
            List<@Valid IdentifierRequest> identifiers) {}

    public record PatientUpdateRequest(
            @NotNull Long branchId,
            @NotBlank @Size(max = 200) String fullName,
            @Past LocalDate dateOfBirth,
            @Size(max = 20) String gender,
            @Size(max = 40) String phone,
            @Email @Size(max = 160) String email,
            @Size(max = 400) String address,
            @Size(max = 150) String emergencyContactName,
            @Size(max = 40) String emergencyContactPhone,
            @Size(max = 5) String bloodGroup,
            @Size(max = 1000) String allergies,
            Boolean active,
            List<@Valid IdentifierRequest> identifiers) {}

    public record PatientIdentifierDto(
            Long id,
            Long branchId,
            String identifierType,
            String identifierValue) {}

    public record PatientResponse(
            Long id,
            Long organizationId,
            Long branchId,
            String branchName,
            String patientNumber,
            String fullName,
            LocalDate dateOfBirth,
            String gender,
            String phone,
            String email,
            String address,
            String emergencyContactName,
            String emergencyContactPhone,
            String bloodGroup,
            String allergies,
            boolean active,
            List<PatientIdentifierDto> identifiers,
            Instant createdAt,
            Instant updatedAt) {}

    public record PatientSummaryDto(
            Long id,
            Long branchId,
            String patientNumber,
            String fullName,
            LocalDate dateOfBirth,
            String gender,
            String phone,
            boolean active) {}

    /**
     * Aggregate view of one patient. Later lanes add their own history lists
     * (consultations, lab orders, invoices) alongside the appointment history.
     */
    public record PatientTimelineDto(
            PatientResponse patient,
            List<AppointmentDtos.AppointmentResponse> appointments) {}
}
