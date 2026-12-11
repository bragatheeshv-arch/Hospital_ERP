package com.medicalerp.role.service;

import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.role.dto.RoleDtos.PermissionDto;
import com.medicalerp.role.dto.RoleDtos.RoleDto;
import com.medicalerp.role.dto.RoleDtos.UpdateRolePermissionsRequest;
import com.medicalerp.role.entity.Permission;
import com.medicalerp.role.entity.Role;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.role.repository.PermissionRepository;
import com.medicalerp.role.repository.RoleRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class RoleService {

    private final RoleRepository roleRepository;
    private final PermissionRepository permissionRepository;
    private final AuditService auditService;

    public RoleService(RoleRepository roleRepository,
                       PermissionRepository permissionRepository,
                       AuditService auditService) {
        this.roleRepository = roleRepository;
        this.permissionRepository = permissionRepository;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public List<RoleDto> listRoles() {
        return roleRepository.findAll(Sort.by(Sort.Direction.ASC, "code"))
                .stream().map(this::toDto).toList();
    }

    @Transactional(readOnly = true)
    public RoleDto getRole(Long id) {
        return toDto(findRole(id));
    }

    @Transactional(readOnly = true)
    public List<PermissionDto> listPermissions() {
        return permissionRepository.findAllByOrderByModuleAscCodeAsc()
                .stream().map(this::toDto).toList();
    }

    @Transactional
    public RoleDto updatePermissions(Long id, UpdateRolePermissionsRequest request) {
        Role role = findRole(id);
        UserPrincipal caller = SecurityUtils.currentPrincipal();
        if (RoleCodes.SUPER_ADMIN.equals(role.getCode()) && !caller.hasRole(RoleCodes.SUPER_ADMIN)) {
            throw ApiException.denied("Only a super administrator may change the SUPER_ADMIN role");
        }

        Set<String> requested = request.permissionCodes().stream()
                .filter(Objects::nonNull)
                .map(String::trim)
                .filter(code -> !code.isEmpty())
                .collect(Collectors.toCollection(LinkedHashSet::new));
        if (RoleCodes.SUPER_ADMIN.equals(role.getCode()) && requested.isEmpty()) {
            throw ApiException.badRequest("SUPER_ADMIN must retain its permissions");
        }

        List<Permission> resolved = permissionRepository.findByCodeIn(requested);
        if (resolved.size() != requested.size()) {
            Set<String> found = resolved.stream().map(Permission::getCode).collect(Collectors.toSet());
            List<String> unknown = requested.stream().filter(code -> !found.contains(code)).toList();
            throw ApiException.badRequest("Unknown permission code(s): " + String.join(", ", unknown));
        }

        role.setPermissions(new LinkedHashSet<>(resolved));
        Role saved = roleRepository.save(role);

        recordAudit(AuditActions.ROLE_CHANGED, saved.getId(),
                "role=" + saved.getCode() + ", permissionCount=" + requested.size());
        return toDto(saved);
    }

    private Role findRole(Long id) {
        return roleRepository.findById(id).orElseThrow(() -> ApiException.notFound("Role"));
    }

    private RoleDto toDto(Role role) {
        List<PermissionDto> permissions = role.getPermissions().stream()
                .sorted(Comparator.comparing(Permission::getCode))
                .map(this::toDto)
                .toList();
        return new RoleDto(role.getId(), role.getCode(), role.getName(), role.getDescription(),
                role.isSystemRole(), permissions);
    }

    private PermissionDto toDto(Permission permission) {
        return new PermissionDto(permission.getId(), permission.getCode(),
                permission.getModule(), permission.getDescription());
    }

    private void recordAudit(String action, Long entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                principal.getOrganizationId(),
                null,
                principal.getUserId(),
                principal.getEmail(),
                action,
                "role",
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
