package com.medicalerp.user.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.user.dto.UserDtos.AssignBranchesRequest;
import com.medicalerp.user.dto.UserDtos.AssignRolesRequest;
import com.medicalerp.user.dto.UserDtos.CreateUserRequest;
import com.medicalerp.user.dto.UserDtos.UpdateUserRequest;
import com.medicalerp.user.dto.UserDtos.UserBranchAssignmentDto;
import com.medicalerp.user.dto.UserDtos.UserDto;
import com.medicalerp.user.dto.UserDtos.UserStatusRequest;
import com.medicalerp.user.service.UserService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/users")
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.USER_READ + "')")
    public ApiResponse<PageResponse<UserDto>> list(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) String role,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(userService.list(search, branchId, role, page, size));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.USER_READ + "')")
    public ApiResponse<UserDto> get(@PathVariable Long id) {
        return ApiResponse.ok(userService.get(id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('" + Permissions.USER_WRITE + "')")
    public ApiResponse<UserDto> create(@Valid @RequestBody CreateUserRequest request) {
        return ApiResponse.ok(userService.create(request));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.USER_WRITE + "')")
    public ApiResponse<UserDto> update(@PathVariable Long id,
                                       @Valid @RequestBody UpdateUserRequest request) {
        return ApiResponse.ok(userService.update(id, request));
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasAuthority('" + Permissions.USER_WRITE + "')")
    public ApiResponse<UserDto> changeStatus(@PathVariable Long id,
                                             @Valid @RequestBody UserStatusRequest request) {
        return ApiResponse.ok(userService.changeStatus(id, request));
    }

    @PutMapping("/{id}/roles")
    @PreAuthorize("hasAuthority('" + Permissions.USER_WRITE + "')")
    public ApiResponse<UserDto> assignRoles(@PathVariable Long id,
                                            @Valid @RequestBody AssignRolesRequest request) {
        return ApiResponse.ok(userService.assignRoles(id, request));
    }

    @PutMapping("/{id}/branches")
    @PreAuthorize("hasAuthority('" + Permissions.USER_WRITE + "')")
    public ApiResponse<UserDto> assignBranches(@PathVariable Long id,
                                               @Valid @RequestBody AssignBranchesRequest request) {
        return ApiResponse.ok(userService.assignBranches(id, request));
    }

    @GetMapping("/{id}/branches")
    @PreAuthorize("hasAuthority('" + Permissions.USER_READ + "')")
    public ApiResponse<List<UserBranchAssignmentDto>> branches(@PathVariable Long id) {
        return ApiResponse.ok(userService.branches(id));
    }
}
