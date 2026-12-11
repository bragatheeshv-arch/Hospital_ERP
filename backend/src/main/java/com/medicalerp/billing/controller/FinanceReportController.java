package com.medicalerp.billing.controller;

import com.medicalerp.billing.dto.BillingDtos.BranchSummaryResponse;
import com.medicalerp.billing.dto.BillingDtos.DailyCollectionResponse;
import com.medicalerp.billing.dto.BillingDtos.OrganizationSummaryResponse;
import com.medicalerp.billing.dto.BillingDtos.OutstandingResponse;
import com.medicalerp.billing.service.FinanceReportService;
import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.role.entity.Permissions;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@RestController
@RequestMapping("/api/v1/billing/reports")
public class FinanceReportController {

    private final FinanceReportService financeReportService;

    public FinanceReportController(FinanceReportService financeReportService) {
        this.financeReportService = financeReportService;
    }

    @GetMapping("/daily-collection")
    @PreAuthorize("hasAuthority('" + Permissions.FINANCE_REPORT_READ + "')")
    public ApiResponse<DailyCollectionResponse> dailyCollection(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return ApiResponse.ok(financeReportService.dailyCollection(branchId, date));
    }

    @GetMapping("/outstanding")
    @PreAuthorize("hasAuthority('" + Permissions.FINANCE_REPORT_READ + "')")
    public ApiResponse<OutstandingResponse> outstanding(@RequestParam(required = false) Long branchId) {
        return ApiResponse.ok(financeReportService.outstanding(branchId));
    }

    @GetMapping("/branch-summary")
    @PreAuthorize("hasAuthority('" + Permissions.FINANCE_REPORT_READ + "')")
    public ApiResponse<BranchSummaryResponse> branchSummary(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(financeReportService.branchSummary(branchId, from, to));
    }

    @GetMapping("/organization-summary")
    @PreAuthorize("hasAuthority('" + Permissions.REPORT_ORG_READ + "') or hasAuthority('"
            + Permissions.FINANCE_REPORT_READ + "')")
    public ApiResponse<OrganizationSummaryResponse> organizationSummary(
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        // FinanceReportService additionally requires a SUPER_ADMIN or
        // ORGANIZATION_ADMIN role on top of either permission checked here.
        return ApiResponse.ok(financeReportService.organizationSummary(from, to));
    }
}
