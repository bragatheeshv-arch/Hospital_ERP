package com.medicalerp.hr.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.hr.dto.HrDtos;
import com.medicalerp.hr.service.AttendanceService;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@RestController
@RequestMapping("/api/v1/hr/attendance")
public class AttendanceController {

    private final AttendanceService attendanceService;

    public AttendanceController(AttendanceService attendanceService) {
        this.attendanceService = attendanceService;
    }

    @PostMapping
    @PreAuthorize("hasAuthority('" + Permissions.HR_WRITE + "')")
    public ApiResponse<HrDtos.AttendanceDto> record(@Valid @RequestBody HrDtos.AttendanceRecordRequest request) {
        return ApiResponse.ok(attendanceService.record(request));
    }

    @PostMapping("/bulk")
    @PreAuthorize("hasAuthority('" + Permissions.HR_WRITE + "')")
    public ApiResponse<HrDtos.AttendanceBulkResult> recordBulk(
            @Valid @RequestBody HrDtos.AttendanceBulkRequest request) {
        return ApiResponse.ok(attendanceService.recordBulk(request));
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.HR_READ + "')")
    public ApiResponse<PageResponse<HrDtos.AttendanceDto>> search(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestParam(required = false) Long employeeId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(attendanceService.search(branchId, date, employeeId, page, size));
    }
}
