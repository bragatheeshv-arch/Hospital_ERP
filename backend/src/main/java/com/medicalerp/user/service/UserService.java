package com.medicalerp.user.service;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.role.entity.Role;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.role.repository.RoleRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import com.medicalerp.user.dto.UserDtos.AssignBranchesRequest;
import com.medicalerp.user.dto.UserDtos.AssignRolesRequest;
import com.medicalerp.user.dto.UserDtos.CreateUserRequest;
import com.medicalerp.user.dto.UserDtos.UpdateUserRequest;
import com.medicalerp.user.dto.UserDtos.UserBranchAssignmentDto;
import com.medicalerp.user.dto.UserDtos.UserDto;
import com.medicalerp.user.dto.UserDtos.UserStatusRequest;
import com.medicalerp.user.entity.RefreshToken;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.entity.UserBranchAssignment;
import com.medicalerp.user.repository.RefreshTokenRepository;
import com.medicalerp.user.repository.UserBranchAssignmentRepository;
import com.medicalerp.user.repository.UserRepository;
import com.medicalerp.user.repository.UserSpecifications;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;

@Service
public class UserService {

    private static final int MAX_PAGE_SIZE = 100;

    private final UserRepository userRepository;
    private final UserBranchAssignmentRepository assignmentRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final RoleRepository roleRepository;
    private final OrganizationRepository organizationRepository;
    private final BranchRepository branchRepository;
    private final PasswordEncoder passwordEncoder;
    private final AuditService auditService;

    public UserService(UserRepository userRepository,
                       UserBranchAssignmentRepository assignmentRepository,
                       RefreshTokenRepository refreshTokenRepository,
                       RoleRepository roleRepository,
                       OrganizationRepository organizationRepository,
                       BranchRepository branchRepository,
                       PasswordEncoder passwordEncoder,
                       AuditService auditService) {
        this.userRepository = userRepository;
        this.assignmentRepository = assignmentRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.roleRepository = roleRepository;
        this.organizationRepository = organizationRepository;
        this.branchRepository = branchRepository;
        this.passwordEncoder = passwordEncoder;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<UserDto> list(String search, Long branchId, String role, int page, int size) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        Specification<User> spec = UserSpecifications.inOrganization(principal.getOrganizationId());

        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
            spec = spec.and(UserSpecifications.inBranch(branchId));
        } else if (!principal.hasRole(RoleCodes.SUPER_ADMIN)) {
            spec = spec.and(UserSpecifications.inAnyBranch(principal.getBranchIds()));
        }
        if (role != null && !role.isBlank()) {
            spec = spec.and(UserSpecifications.hasRole(role));
        }
        spec = spec.and(UserSpecifications.search(search));

        Page<User> result = userRepository.findAll(spec,
                PageRequest.of(normalizePage(page), normalizeSize(size), Sort.by(Sort.Direction.ASC, "fullName")));
        return PageResponse.from(result, this::toDto);
    }

    @Transactional(readOnly = true)
    public UserDto get(Long id) {
        User user = find(id);
        assertManageable(user);
        return toDto(user);
    }

    @Transactional(readOnly = true)
    public List<UserBranchAssignmentDto> branches(Long id) {
        User user = find(id);
        assertManageable(user);
        return assignmentRepository.findByUserId(id).stream()
                .sorted(Comparator.comparing(a -> a.getBranch().getName(), String.CASE_INSENSITIVE_ORDER))
                .map(a -> new UserBranchAssignmentDto(
                        a.getId(),
                        a.getBranch().getId(),
                        a.getBranch().getName(),
                        a.getBranch().getCode(),
                        a.getAssignmentRole(),
                        a.isActive()))
                .toList();
    }

    @Transactional
    public UserDto create(CreateUserRequest request) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        Long organizationId = resolveTargetOrganizationId(request.organizationId(), principal);
        SecurityUtils.assertOrganizationAccess(organizationId);
        Organization organization = organizationRepository.findById(organizationId)
                .orElseThrow(() -> ApiException.notFound("Organization"));

        String email = request.email().trim().toLowerCase(Locale.ROOT);
        if (userRepository.existsByEmailIgnoreCase(email)) {
            throw ApiException.conflict("Email is already registered: " + email);
        }

        Branch homeBranch = request.homeBranchId() == null ? null : resolveBranch(request.homeBranchId());
        Set<Role> roles = resolveRoles(request.roleCodes());

        User user = new User();
        user.setOrganization(organization);
        user.setHomeBranch(homeBranch);
        user.setEmail(email);
        user.setFullName(request.fullName().trim());
        user.setPhone(request.phone());
        user.setDesignation(request.designation());
        user.setPasswordHash(passwordEncoder.encode(request.password()));
        user.setMustChangePassword(true);
        user.setEnabled(true);
        user.setRoles(roles);
        User saved = userRepository.save(user);

        List<Long> requestedBranchIds = request.branchIds() == null ? List.of() : request.branchIds();
        String primaryRole = roles.stream().map(Role::getCode).sorted().findFirst().orElse(null);
        for (Long branchId : new LinkedHashSet<>(requestedBranchIds)) {
            Branch branch = resolveBranch(branchId);
            UserBranchAssignment assignment = new UserBranchAssignment();
            assignment.setUser(saved);
            assignment.setBranch(branch);
            assignment.setAssignmentRole(primaryRole);
            assignment.setActive(true);
            assignmentRepository.save(assignment);
        }

        recordAudit(organizationId, saved.getHomeBranch() == null ? null : saved.getHomeBranch().getId(),
                AuditActions.USER_CREATED, saved.getId(),
                "email=" + email + ", roles=" + sortedCodes(roles));
        return toDto(saved);
    }

    /**
     * Organization the new user is placed in. Default (null request field) is
     * the caller's organization — the historical behavior. A SUPER_ADMIN may
     * bootstrap a user in another organization by supplying
     * {@code organizationId}; any other caller naming a different organization
     * is rejected rather than silently placing the user cross-organization.
     * Existence of the target organization is validated by the caller.
     */
    private Long resolveTargetOrganizationId(Long requestedOrganizationId, UserPrincipal principal) {
        Long callerOrganizationId = principal.getOrganizationId();
        if (requestedOrganizationId == null) {
            return callerOrganizationId;
        }
        if (principal.hasRole(RoleCodes.SUPER_ADMIN)) {
            return requestedOrganizationId;
        }
        if (!requestedOrganizationId.equals(callerOrganizationId)) {
            throw ApiException.denied("Cannot create a user in another organization");
        }
        return callerOrganizationId;
    }

    @Transactional
    public UserDto update(Long id, UpdateUserRequest request) {
        User user = find(id);
        assertManageable(user);

        Branch homeBranch = request.homeBranchId() == null ? null : resolveBranch(request.homeBranchId());
        user.setFullName(request.fullName().trim());
        user.setPhone(request.phone());
        user.setDesignation(request.designation());
        user.setHomeBranch(homeBranch);
        User saved = userRepository.save(user);

        recordAudit(saved.getOrganization().getId(),
                saved.getHomeBranch() == null ? null : saved.getHomeBranch().getId(),
                AuditActions.USER_UPDATED, saved.getId(), "email=" + saved.getEmail());
        return toDto(saved);
    }

    @Transactional
    public UserDto changeStatus(Long id, UserStatusRequest request) {
        User user = find(id);
        assertManageable(user);

        boolean target = Boolean.TRUE.equals(request.enabled());
        if (!target && user.getId().equals(SecurityUtils.currentUserId())) {
            throw ApiException.badRequest("You cannot disable your own account");
        }
        user.setEnabled(target);
        User saved = userRepository.save(user);
        if (!target) {
            revokeRefreshTokens(user.getId());
        }

        recordAudit(saved.getOrganization().getId(), null,
                target ? AuditActions.USER_UPDATED : AuditActions.USER_DISABLED,
                saved.getId(), "enabled=" + target);
        return toDto(saved);
    }

    @Transactional
    public UserDto assignRoles(Long id, AssignRolesRequest request) {
        User user = find(id);
        assertManageable(user);

        Set<Role> roles = resolveRoles(request.roleCodes());
        String before = sortedCodes(user.getRoles());
        user.setRoles(roles);
        User saved = userRepository.save(user);

        recordAudit(saved.getOrganization().getId(),
                saved.getHomeBranch() == null ? null : saved.getHomeBranch().getId(),
                AuditActions.ROLE_CHANGED, saved.getId(),
                "from=" + before + ", to=" + sortedCodes(roles));
        return toDto(saved);
    }

    @Transactional
    public UserDto assignBranches(Long id, AssignBranchesRequest request) {
        User user = find(id);
        assertManageable(user);

        List<Long> requested = new ArrayList<>(new LinkedHashSet<>(request.branchIds()));
        Map<Long, UserBranchAssignment> existing = assignmentRepository.findByUserId(id).stream()
                .collect(Collectors.toMap(a -> a.getBranch().getId(), a -> a, (a, b) -> a));
        String primaryRole = user.getRoles().stream().map(Role::getCode).sorted().findFirst().orElse(null);

        for (Long branchId : requested) {
            Branch branch = resolveBranch(branchId);
            UserBranchAssignment assignment = existing.get(branchId);
            if (assignment == null) {
                assignment = new UserBranchAssignment();
                assignment.setUser(user);
                assignment.setBranch(branch);
                assignment.setAssignmentRole(primaryRole);
            }
            assignment.setActive(true);
            assignmentRepository.save(assignment);
        }
        for (UserBranchAssignment assignment : existing.values()) {
            if (!requested.contains(assignment.getBranch().getId()) && assignment.isActive()) {
                assignment.setActive(false);
                assignmentRepository.save(assignment);
            }
        }

        recordAudit(user.getOrganization().getId(), null, AuditActions.USER_UPDATED, user.getId(),
                "branches=" + requested);
        return toDto(user);
    }

    private User find(Long id) {
        return userRepository.findById(id).orElseThrow(() -> ApiException.notFound("User"));
    }

    /**
     * Same organization, in-scope branch overlap, and the super-admin guard: a
     * non-super-admin may never read or mutate a super administrator account.
     */
    private void assertManageable(User user) {
        SecurityUtils.assertOrganizationAccess(user.getOrganization().getId());
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (!principal.hasRole(RoleCodes.SUPER_ADMIN)
                && user.getRoles().stream().anyMatch(r -> RoleCodes.SUPER_ADMIN.equals(r.getCode()))) {
            throw ApiException.denied("Only a super administrator may access a super administrator account");
        }
        if (principal.hasRole(RoleCodes.SUPER_ADMIN)) {
            return;
        }

        boolean hasHomeBranch = user.getHomeBranch() != null;
        List<UserBranchAssignment> assignments = assignmentRepository.findByUserId(user.getId());
        if (!hasHomeBranch && assignments.isEmpty()) {
            return; // unassigned user: an organization-level record, visible to org admins
        }
        boolean visible = hasHomeBranch && principal.canAccessBranch(user.getHomeBranch().getId());
        if (!visible) {
            visible = assignments.stream()
                    .filter(UserBranchAssignment::isActive)
                    .anyMatch(a -> principal.canAccessBranch(a.getBranch().getId()));
        }
        if (!visible) {
            throw ApiException.branchDenied();
        }
    }

    private Branch resolveBranch(Long branchId) {
        if (branchId == null) {
            throw ApiException.badRequest("Branch id is required");
        }
        SecurityUtils.assertBranchAccess(branchId);
        Branch branch = branchRepository.findById(branchId)
                .orElseThrow(() -> ApiException.notFound("Branch"));
        SecurityUtils.assertOrganizationAccess(branch.getOrganization().getId());
        return branch;
    }

    private Set<Role> resolveRoles(List<String> roleCodes) {
        boolean callerIsSuperAdmin = SecurityUtils.isSuperAdmin();
        Set<Role> roles = new LinkedHashSet<>();
        for (String raw : roleCodes) {
            String code = raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
            if (code.isEmpty()) {
                continue;
            }
            Role role = roleRepository.findByCode(code)
                    .orElseThrow(() -> ApiException.badRequest("Unknown role: " + code));
            if (RoleCodes.SUPER_ADMIN.equals(code) && !callerIsSuperAdmin) {
                throw ApiException.denied("Only a super administrator may assign the SUPER_ADMIN role");
            }
            roles.add(role);
        }
        if (roles.isEmpty()) {
            throw ApiException.badRequest("At least one role is required");
        }
        return roles;
    }

    private void revokeRefreshTokens(Long userId) {
        Instant now = Instant.now();
        for (RefreshToken token : refreshTokenRepository.findAll()) {
            if (!token.getUser().getId().equals(userId)) {
                continue;
            }
            if (token.getRevokedAt() != null) {
                continue;
            }
            token.setRevokedAt(now);
            refreshTokenRepository.save(token);
        }
    }

    private UserDto toDto(User user) {
        Set<Long> branchIds = new TreeSet<>();
        if (user.getHomeBranch() != null) {
            branchIds.add(user.getHomeBranch().getId());
        }
        assignmentRepository.findAllActiveByUserId(user.getId())
                .forEach(a -> branchIds.add(a.getBranch().getId()));

        Organization organization = user.getOrganization();
        return new UserDto(
                user.getId(),
                user.getEmail(),
                user.getFullName(),
                user.getPhone(),
                user.getDesignation(),
                organization.getId(),
                organization.getName(),
                user.getHomeBranch() == null ? null : user.getHomeBranch().getId(),
                user.getHomeBranch() == null ? null : user.getHomeBranch().getName(),
                user.isEnabled(),
                user.isMustChangePassword(),
                user.isLocked(),
                user.getLastLoginAt(),
                sortedRoles(user.getRoles()),
                new ArrayList<>(branchIds),
                user.getCreatedAt()
        );
    }

    private static List<String> sortedRoles(Set<Role> roles) {
        return roles.stream().map(Role::getCode).sorted().toList();
    }

    private static String sortedCodes(Set<Role> roles) {
        return String.join(",", sortedRoles(roles));
    }

    private static int normalizePage(int page) {
        return Math.max(page, 0);
    }

    private static int normalizeSize(int size) {
        if (size <= 0) return 20;
        return Math.min(size, MAX_PAGE_SIZE);
    }

    private void recordAudit(Long organizationId, Long branchId, String action, Long entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                organizationId,
                branchId,
                principal.getUserId(),
                principal.getEmail(),
                action,
                "user",
                entityId == null ? null : String.valueOf(entityId),
                details,
                CorrelationIdFilter.current(),
                currentIp()
        ));
    }

    private static String currentIp() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (attributes instanceof ServletRequestAttributes servlet) {
            return servlet.getRequest().getRemoteAddr();
        }
        return null;
    }
}
