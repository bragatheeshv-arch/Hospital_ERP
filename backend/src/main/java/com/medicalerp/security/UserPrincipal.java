package com.medicalerp.security;

import com.medicalerp.role.entity.Permission;
import com.medicalerp.role.entity.Role;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.entity.UserBranchAssignment;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Authenticated principal. Branch access is resolved from persisted
 * assignments at authentication time — never from a request parameter.
 */
public class UserPrincipal implements UserDetails {

    private final Long userId;
    private final Long organizationId;
    private final String email;
    private final String fullName;
    private final String passwordHash;
    private final boolean enabled;
    private final boolean locked;
    private final boolean mustChangePassword;
    private final Set<String> roleCodes;
    private final Set<String> permissions;
    private final Set<Long> branchIds;
    private final Long homeBranchId;

    public UserPrincipal(User user, Collection<UserBranchAssignment> assignments) {
        this.userId = user.getId();
        this.organizationId = user.getOrganization().getId();
        this.email = user.getEmail();
        this.fullName = user.getFullName();
        this.passwordHash = user.getPasswordHash();
        this.enabled = user.isEnabled();
        this.locked = user.isLocked();
        this.mustChangePassword = user.isMustChangePassword();
        this.homeBranchId = user.getHomeBranch() == null ? null : user.getHomeBranch().getId();
        this.roleCodes = user.getRoles().stream().map(Role::getCode).collect(Collectors.toCollection(LinkedHashSet::new));
        this.permissions = user.getRoles().stream()
                .flatMap(r -> r.getPermissions().stream())
                .map(Permission::getCode)
                .collect(Collectors.toCollection(LinkedHashSet::new));
        Set<Long> branches = assignments.stream()
                .filter(UserBranchAssignment::isActive)
                .map(a -> a.getBranch().getId())
                .collect(Collectors.toCollection(LinkedHashSet::new));
        if (this.homeBranchId != null) {
            branches.add(this.homeBranchId);
        }
        this.branchIds = branches;
    }

    public Long getUserId() { return userId; }
    public Long getOrganizationId() { return organizationId; }
    public String getEmail() { return email; }
    public String getFullName() { return fullName; }
    public boolean isMustChangePassword() { return mustChangePassword; }
    public Set<String> getRoleCodes() { return roleCodes; }
    public Set<String> getPermissions() { return permissions; }
    public Set<Long> getBranchIds() { return branchIds; }
    public Long getHomeBranchId() { return homeBranchId; }

    public boolean hasRole(String roleCode) { return roleCodes.contains(roleCode); }
    public boolean hasPermission(String permission) { return permissions.contains(permission); }
    public boolean canAccessBranch(Long branchId) {
        if (branchId == null) return false;
        return roleCodes.contains("SUPER_ADMIN") || branchIds.contains(branchId);
    }

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        Set<GrantedAuthority> authorities = new LinkedHashSet<>();
        roleCodes.forEach(r -> authorities.add(new SimpleGrantedAuthority("ROLE_" + r)));
        permissions.forEach(p -> authorities.add(new SimpleGrantedAuthority(p)));
        return authorities;
    }

    @Override public String getPassword() { return passwordHash; }
    @Override public String getUsername() { return email; }
    @Override public boolean isAccountNonExpired() { return true; }
    @Override public boolean isAccountNonLocked() { return !locked; }
    @Override public boolean isCredentialsNonExpired() { return true; }
    @Override public boolean isEnabled() { return enabled; }
}
