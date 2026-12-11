package com.medicalerp.branch.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/** Request/response contracts for the branch module. */
public final class BranchDtos {
    private BranchDtos() {}

    public record BranchDto(
            Long id,
            Long organizationId,
            String organizationName,
            String name,
            String code,
            String address,
            String city,
            String state,
            String postalCode,
            String contactNumber,
            String email,
            String timezone,
            boolean active,
            Instant createdAt,
            Instant updatedAt
    ) {}

    public record BranchSummaryDto(
            Long id,
            String name,
            String code,
            String city,
            boolean active
    ) {}

    public record CreateBranchRequest(
            @NotBlank @Size(max = 200) String name,
            @NotBlank @Size(max = 40) String code,
            @Size(max = 400) String address,
            @Size(max = 100) String city,
            @Size(max = 100) String state,
            @Size(max = 20) String postalCode,
            @Size(max = 40) String contactNumber,
            @Email @Size(max = 160) String email,
            @Size(max = 60) String timezone,
            Long organizationId
    ) {}

    public record UpdateBranchRequest(
            @NotBlank @Size(max = 200) String name,
            @Size(max = 400) String address,
            @Size(max = 100) String city,
            @Size(max = 100) String state,
            @Size(max = 20) String postalCode,
            @Size(max = 40) String contactNumber,
            @Email @Size(max = 160) String email,
            @Size(max = 60) String timezone
    ) {}

    public record BranchStatusRequest(@NotNull Boolean active) {}
}
