package com.medicalerp.appointment.dto;

import com.medicalerp.appointment.entity.AppointmentStatus;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;

/** Request/response payloads for appointment booking and status flow. */
public final class AppointmentDtos {

    private AppointmentDtos() {}

    public record AppointmentCreateRequest(
            @NotNull Long branchId,
            @NotNull Long patientId,
            @NotNull Long doctorId,
            Long departmentId,
            @NotNull LocalDate appointmentDate,
            @NotNull LocalTime startTime,
            LocalTime endTime,
            @Size(max = 500) String reason,
            @Size(max = 1000) String notes) {}

    public record AppointmentUpdateRequest(
            @NotNull Long doctorId,
            Long departmentId,
            @NotNull LocalDate appointmentDate,
            @NotNull LocalTime startTime,
            LocalTime endTime,
            @Size(max = 500) String reason,
            @Size(max = 1000) String notes) {}

    public record AppointmentStatusRequest(
            @NotNull AppointmentStatus status,
            @Size(max = 500) String note) {}

    public record AppointmentResponse(
            Long id,
            Long organizationId,
            Long branchId,
            Long patientId,
            String patientNumber,
            String patientName,
            Long doctorId,
            String doctorName,
            Long departmentId,
            String departmentName,
            LocalDate appointmentDate,
            LocalTime startTime,
            LocalTime endTime,
            AppointmentStatus status,
            String reason,
            String notes,
            Long createdBy,
            Instant createdAt,
            Instant updatedAt) {}
}
