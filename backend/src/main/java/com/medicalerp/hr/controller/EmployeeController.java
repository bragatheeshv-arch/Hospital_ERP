package com.medicalerp.hr.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.hr.dto.HrDtos;
import com.medicalerp.hr.entity.EmploymentStatus;
import com.medicalerp.hr.service.AttendanceService;
import com.medicalerp.hr.service.EmployeeService;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/v1/hr")
public class EmployeeController {

    private final EmployeeService employeeService;
    private final AttendanceService attendanceService;

    public EmployeeController(EmployeeService employeeService, AttendanceService attendanceService) {
        this.employeeService = employeeService;
        this.attendanceService = attendanceService;
    }

    @GetMapping("/employees")
    @PreAuthorize("hasAuthority('" + Permissions.HR_READ + "')")
    public ApiResponse<PageResponse<HrDtos.EmployeeDto>> search(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) Long departmentId,
            @RequestParam(required = false) EmploymentStatus status,
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(employeeService.search(branchId, departmentId, status, search, page, size));
    }

    @PostMapping("/employees")
    @PreAuthorize("hasAuthority('" + Permissions.HR_WRITE + "')")
    public ApiResponse<HrDtos.EmployeeView> create(@Valid @RequestBody HrDtos.CreateEmployeeRequest request) {
        return ApiResponse.ok(employeeService.create(request));
    }

    @GetMapping("/employees/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.HR_READ + "')")
    public ApiResponse<HrDtos.EmployeeView> get(@PathVariable Long id) {
        return ApiResponse.ok(employeeService.get(id));
    }

    @PutMapping("/employees/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.HR_WRITE + "')")
    public ApiResponse<HrDtos.EmployeeView> update(@PathVariable Long id,
                                                   @Valid @RequestBody HrDtos.UpdateEmployeeRequest request) {
        return ApiResponse.ok(employeeService.update(id, request));
    }

    @PatchMapping("/employees/{id}/status")
    @PreAuthorize("hasAuthority('" + Permissions.HR_WRITE + "')")
    public ApiResponse<HrDtos.EmployeeView> changeStatus(@PathVariable Long id,
                                                         @Valid @RequestBody HrDtos.EmployeeStatusRequest request) {
        return ApiResponse.ok(employeeService.changeStatus(id, request));
    }

    @GetMapping("/employees/{id}/attendance")
    @PreAuthorize("hasAuthority('" + Permissions.HR_READ + "')")
    public ApiResponse<List<HrDtos.AttendanceDto>> employeeAttendance(
            @PathVariable Long id,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(attendanceService.forEmployee(id, from, to));
    }

    @GetMapping("/summary")
    @PreAuthorize("hasAuthority('" + Permissions.HR_READ + "')")
    public ApiResponse<HrDtos.HrSummaryDto> summary(@RequestParam(required = false) Long branchId) {
        return ApiResponse.ok(employeeService.summary(branchId));
    }
}
