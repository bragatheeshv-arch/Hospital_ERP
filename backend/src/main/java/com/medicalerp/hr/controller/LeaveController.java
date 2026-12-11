package com.medicalerp.hr.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.hr.dto.HrDtos;
import com.medicalerp.hr.entity.LeaveStatus;
import com.medicalerp.hr.service.LeaveService;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/hr/leaves")
public class LeaveController {

    private final LeaveService leaveService;

    public LeaveController(LeaveService leaveService) {
        this.leaveService = leaveService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.HR_READ + "')")
    public ApiResponse<PageResponse<HrDtos.LeaveRequestDto>> search(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) LeaveStatus status,
            @RequestParam(required = false) Long employeeId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(leaveService.search(branchId, status, employeeId, page, size));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('" + Permissions.HR_WRITE + "')")
    public ApiResponse<HrDtos.LeaveRequestDto> create(@Valid @RequestBody HrDtos.CreateLeaveRequest request) {
        return ApiResponse.ok(leaveService.create(request));
    }

    @PostMapping("/{id}/approve")
    @PreAuthorize("hasAuthority('" + Permissions.HR_APPROVE + "')")
    public ApiResponse<HrDtos.LeaveRequestDto> approve(
            @PathVariable Long id,
            @RequestBody(required = false) HrDtos.LeaveDecisionRequest request) {
        return ApiResponse.ok(leaveService.approve(id, request == null ? null : request.note()));
    }

    @PostMapping("/{id}/reject")
    @PreAuthorize("hasAuthority('" + Permissions.HR_APPROVE + "')")
    public ApiResponse<HrDtos.LeaveRequestDto> reject(
            @PathVariable Long id,
            @RequestBody(required = false) HrDtos.LeaveDecisionRequest request) {
        return ApiResponse.ok(leaveService.reject(id, request == null ? null : request.note()));
    }

    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAuthority('" + Permissions.HR_WRITE + "')")
    public ApiResponse<HrDtos.LeaveRequestDto> cancel(@PathVariable Long id) {
        return ApiResponse.ok(leaveService.cancel(id));
    }
}
