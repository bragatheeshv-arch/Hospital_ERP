package com.medicalerp.role.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.role.dto.RoleDtos.PermissionDto;
import com.medicalerp.role.dto.RoleDtos.RoleDto;
import com.medicalerp.role.dto.RoleDtos.UpdateRolePermissionsRequest;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.role.service.RoleService;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class RoleController {

    private final RoleService roleService;

    public RoleController(RoleService roleService) {
        this.roleService = roleService;
    }

    @GetMapping("/roles")
    @PreAuthorize("hasAuthority('" + Permissions.ROLE_READ + "')")
    public ApiResponse<List<RoleDto>> listRoles() {
        return ApiResponse.ok(roleService.listRoles());
    }

    @GetMapping("/roles/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.ROLE_READ + "')")
    public ApiResponse<RoleDto> getRole(@PathVariable Long id) {
        return ApiResponse.ok(roleService.getRole(id));
    }

    @GetMapping("/permissions")
    @PreAuthorize("hasAuthority('" + Permissions.ROLE_READ + "')")
    public ApiResponse<List<PermissionDto>> listPermissions() {
        return ApiResponse.ok(roleService.listPermissions());
    }

    @PutMapping("/roles/{id}/permissions")
    @PreAuthorize("hasAuthority('" + Permissions.ROLE_WRITE + "')")
    public ApiResponse<RoleDto> updatePermissions(@PathVariable Long id,
                                                  @Valid @RequestBody UpdateRolePermissionsRequest request) {
        return ApiResponse.ok(roleService.updatePermissions(id, request));
    }
}
