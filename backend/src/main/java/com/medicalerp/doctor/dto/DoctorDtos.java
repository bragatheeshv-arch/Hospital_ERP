package com.medicalerp.doctor.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

/** Request/response payloads for the doctor roster. */
public final class DoctorDtos {

    private DoctorDtos() {}

    public record DoctorRequest(
            @NotNull Long branchId,
            @NotNull Long departmentId,
            Long userId,
            @NotBlank @Size(max = 200) String fullName,
            @Size(max = 120) String specialization,
            @Size(max = 160) String qualification,
            @Size(max = 40) String contactNumber,
            @Email @Size(max = 160) String email,
            @NotNull @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal consultationFee,
            @Size(max = 30) String employmentStatus,
            Boolean available) {}

    public record DoctorResponse(
            Long id,
            Long organizationId,
            Long branchId,
            Long departmentId,
            String departmentName,
            Long userId,
            String fullName,
            String specialization,
            String qualification,
            String contactNumber,
            String email,
            BigDecimal consultationFee,
            String employmentStatus,
            boolean available,
            Instant createdAt,
            Instant updatedAt) {}

    public record DoctorSummaryDto(
            Long id,
            Long branchId,
            Long departmentId,
            String fullName,
            String specialization,
            String contactNumber,
            BigDecimal consultationFee,
            String employmentStatus,
            boolean available) {}

    public record DoctorSlotDto(
            LocalTime startTime,
            LocalTime endTime,
            boolean booked) {}

    public record DoctorAvailabilityDto(
            Long doctorId,
            String doctorName,
            LocalDate date,
            boolean available,
            String employmentStatus,
            List<DoctorSlotDto> slots) {}
}
