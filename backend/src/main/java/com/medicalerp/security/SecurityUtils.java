package com.medicalerp.security;

import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

/** Access to the current principal, plus the branch-ownership guard used by every service. */
public final class SecurityUtils {

    private SecurityUtils() {}

    public static UserPrincipal currentPrincipal() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof UserPrincipal principal)) {
            throw new ApiException(ErrorCode.AUTHENTICATION_FAILED, HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        return principal;
    }

    public static Long currentUserId() {
        return currentPrincipal().getUserId();
    }

    public static Long currentOrgId() {
        return currentPrincipal().getOrganizationId();
    }

    /**
     * Enforces that the authenticated user may touch the given branch.
     * This is the single backend choke point for branch isolation.
     */
    public static void assertBranchAccess(Long branchId) {
        UserPrincipal principal = currentPrincipal();
        if (!principal.canAccessBranch(branchId)) {
            throw ApiException.branchDenied();
        }
    }

    public static void assertOrganizationAccess(Long organizationId) {
        UserPrincipal principal = currentPrincipal();
        if (principal.getRoleCodes().contains("SUPER_ADMIN")) return;
        if (!principal.getOrganizationId().equals(organizationId)) {
            throw new ApiException(ErrorCode.ORGANIZATION_ACCESS_DENIED, HttpStatus.FORBIDDEN,
                    "You are not authorized to access this organization");
        }
    }

    /** Branch an operation writes to when the client did not name one. */
    public static Long requireDefaultBranch() {
        UserPrincipal principal = currentPrincipal();
        if (principal.getHomeBranchId() != null) return principal.getHomeBranchId();
        return principal.getBranchIds().stream().findFirst()
                .orElseThrow(() -> ApiException.denied("No branch assigned to your account"));
    }

    public static boolean isSuperAdmin() {
        return currentPrincipal().getRoleCodes().contains("SUPER_ADMIN");
    }
}
