package com.medicalerp.role.dto;

import jakarta.validation.constraints.NotNull;

import java.util.List;
import java.util.Set;

/** Request/response contracts for roles and permissions. */
public final class RoleDtos {
    private RoleDtos() {}

    public record PermissionDto(
            Long id,
            String code,
            String module,
            String description
    ) {}

    public record RoleDto(
            Long id,
            String code,
            String name,
            String description,
            boolean systemRole,
            List<PermissionDto> permissions
    ) {}

    public record UpdateRolePermissionsRequest(@NotNull Set<String> permissionCodes) {}
}
