package com.medicalerp.report.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.report.dto.ReportDtos.BranchDashboardDto;
import com.medicalerp.report.dto.ReportDtos.SuperAdminDashboardDto;
import com.medicalerp.report.service.DashboardService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

/** Dashboard rollups. Read-only; no audit trail is written for reporting. */
@RestController
@RequestMapping("/api/v1/reports")
public class DashboardController {

    private final DashboardService dashboardService;

    public DashboardController(DashboardService dashboardService) {
        this.dashboardService = dashboardService;
    }

    @GetMapping("/organization")
    @PreAuthorize("hasAuthority('REPORT_ORG_READ')")
    public ApiResponse<SuperAdminDashboardDto> organization(
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(dashboardService.organizationDashboard(from, to));
    }

    @GetMapping("/branch")
    @PreAuthorize("hasAuthority('REPORT_BRANCH_READ')")
    public ApiResponse<BranchDashboardDto> branch(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(dashboardService.branchDashboard(branchId, from, to));
    }
}
