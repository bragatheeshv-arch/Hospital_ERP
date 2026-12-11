package com.medicalerp.auth.dto;

import java.util.Set;

public record UserSessionDto(
        Long id,
        String email,
        String fullName,
        String designation,
        Long organizationId,
        String organizationName,
        Long homeBranchId,
        Set<Long> branchIds,
        Set<String> roles,
        Set<String> permissions,
        boolean mustChangePassword
) {}
