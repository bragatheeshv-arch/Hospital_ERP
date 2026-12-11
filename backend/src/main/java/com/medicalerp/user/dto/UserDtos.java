package com.medicalerp.user.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;

/** Request/response contracts for the user module. Never exposes password hashes. */
public final class UserDtos {
    private UserDtos() {}

    public record UserDto(
            Long id,
            String email,
            String fullName,
            String phone,
            String designation,
            Long organizationId,
            String organizationName,
            Long homeBranchId,
            String homeBranchName,
            boolean enabled,
            boolean mustChangePassword,
            boolean locked,
            Instant lastLoginAt,
            List<String> roles,
            List<Long> branchIds,
            Instant createdAt
    ) {}

    public record CreateUserRequest(
            @NotBlank @Email @Size(max = 190) String email,
            @NotBlank @Size(min = 8, max = 72) String password,
            @NotBlank @Size(max = 150) String fullName,
            @Size(max = 40) String phone,
            @Size(max = 100) String designation,
            Long homeBranchId,
            @NotEmpty List<String> roleCodes,
            List<Long> branchIds,
            Long organizationId
    ) {}

    public record UpdateUserRequest(
            @NotBlank @Size(max = 150) String fullName,
            @Size(max = 40) String phone,
            @Size(max = 100) String designation,
            Long homeBranchId
    ) {}

    public record AssignRolesRequest(@NotEmpty List<String> roleCodes) {}

    public record AssignBranchesRequest(@NotNull List<Long> branchIds) {}

    public record UserStatusRequest(@NotNull Boolean enabled) {}

    public record UserBranchAssignmentDto(
            Long id,
            Long branchId,
            String branchName,
            String branchCode,
            String assignmentRole,
            boolean active
    ) {}
}
