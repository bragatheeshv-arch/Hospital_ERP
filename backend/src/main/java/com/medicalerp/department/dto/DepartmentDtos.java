package com.medicalerp.department.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/** Request/response contracts for the department module. */
public final class DepartmentDtos {
    private DepartmentDtos() {}

    public record DepartmentDto(
            Long id,
            Long branchId,
            String branchName,
            String name,
            String code,
            String kind,
            boolean active,
            Instant createdAt,
            Instant updatedAt
    ) {}

    public record CreateDepartmentRequest(
            @NotBlank @Size(max = 150) String name,
            @NotBlank @Size(max = 40) String code,
            @Size(max = 40) String kind
    ) {}

    public record UpdateDepartmentRequest(
            @NotBlank @Size(max = 150) String name,
            @Size(max = 40) String kind
    ) {}

    public record DepartmentStatusRequest(@NotNull Boolean active) {}
}
