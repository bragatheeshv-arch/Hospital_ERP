package com.medicalerp.department.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.department.dto.DepartmentDtos.CreateDepartmentRequest;
import com.medicalerp.department.dto.DepartmentDtos.DepartmentDto;
import com.medicalerp.department.dto.DepartmentDtos.DepartmentStatusRequest;
import com.medicalerp.department.dto.DepartmentDtos.UpdateDepartmentRequest;
import com.medicalerp.department.service.DepartmentService;
import com.medicalerp.role.entity.Permissions;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class DepartmentController {

    private final DepartmentService departmentService;

    public DepartmentController(DepartmentService departmentService) {
        this.departmentService = departmentService;
    }

    @GetMapping("/branches/{branchId}/departments")
    @PreAuthorize("hasAuthority('" + Permissions.DEPARTMENT_READ + "')")
    public ApiResponse<List<DepartmentDto>> listByBranch(@PathVariable Long branchId) {
        return ApiResponse.ok(departmentService.listByBranch(branchId));
    }

    @PostMapping("/branches/{branchId}/departments")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('" + Permissions.DEPARTMENT_WRITE + "')")
    public ApiResponse<DepartmentDto> create(@PathVariable Long branchId,
                                             @Valid @RequestBody CreateDepartmentRequest request) {
        return ApiResponse.ok(departmentService.create(branchId, request));
    }

    @PutMapping("/departments/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.DEPARTMENT_WRITE + "')")
    public ApiResponse<DepartmentDto> update(@PathVariable Long id,
                                             @Valid @RequestBody UpdateDepartmentRequest request) {
        return ApiResponse.ok(departmentService.update(id, request));
    }

    @PatchMapping("/departments/{id}/status")
    @PreAuthorize("hasAuthority('" + Permissions.DEPARTMENT_WRITE + "')")
    public ApiResponse<DepartmentDto> changeStatus(@PathVariable Long id,
                                                   @Valid @RequestBody DepartmentStatusRequest request) {
        return ApiResponse.ok(departmentService.changeStatus(id, request));
    }
}
