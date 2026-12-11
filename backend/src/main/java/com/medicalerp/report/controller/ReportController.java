package com.medicalerp.report.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.report.dto.ReportDtos.AppointmentStatusCount;
import com.medicalerp.report.dto.ReportDtos.AuditActionCount;
import com.medicalerp.report.dto.ReportDtos.BranchComparisonRow;
import com.medicalerp.report.dto.ReportDtos.DepartmentActivityRow;
import com.medicalerp.report.dto.ReportDtos.FinancialSummaryDto;
import com.medicalerp.report.dto.ReportDtos.MonthlySeriesPoint;
import com.medicalerp.report.service.ReportQueryService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

/** Reporting endpoints. Read-only; no audit trail is written for reporting. */
@RestController
@RequestMapping("/api/v1/reports")
public class ReportController {

    private final ReportQueryService reportQueryService;

    public ReportController(ReportQueryService reportQueryService) {
        this.reportQueryService = reportQueryService;
    }

    @GetMapping("/branch-comparison")
    @PreAuthorize("hasAuthority('REPORT_ORG_READ')")
    public ApiResponse<List<BranchComparisonRow>> branchComparison(
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(reportQueryService.branchComparison(from, to));
    }

    @GetMapping("/patients-monthly")
    @PreAuthorize("hasAuthority('REPORT_BRANCH_READ')")
    public ApiResponse<List<MonthlySeriesPoint>> patientsMonthly(
            @RequestParam(required = false) Long branchId,
            @RequestParam(defaultValue = "12") int months) {
        return ApiResponse.ok(reportQueryService.patientsMonthly(branchId, months));
    }

    @GetMapping("/revenue-monthly")
    @PreAuthorize("hasAuthority('REPORT_BRANCH_READ')")
    public ApiResponse<List<MonthlySeriesPoint>> revenueMonthly(
            @RequestParam(required = false) Long branchId,
            @RequestParam(defaultValue = "12") int months) {
        return ApiResponse.ok(reportQueryService.revenueMonthly(branchId, months));
    }

    @GetMapping("/appointment-status")
    @PreAuthorize("hasAuthority('REPORT_BRANCH_READ')")
    public ApiResponse<List<AppointmentStatusCount>> appointmentStatus(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(reportQueryService.appointmentStatusCounts(branchId, from, to));
    }

    @GetMapping("/department-activity")
    @PreAuthorize("hasAuthority('REPORT_BRANCH_READ')")
    public ApiResponse<List<DepartmentActivityRow>> departmentActivity(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(reportQueryService.departmentActivity(branchId, from, to));
    }

    @GetMapping("/financial")
    @PreAuthorize("hasAuthority('REPORT_BRANCH_READ')")
    public ApiResponse<FinancialSummaryDto> financial(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(reportQueryService.financialSummary(branchId, from, to));
    }

    @GetMapping("/audit-summary")
    @PreAuthorize("hasAuthority('REPORT_BRANCH_READ')")
    public ApiResponse<List<AuditActionCount>> auditSummary(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return ApiResponse.ok(reportQueryService.auditSummary(branchId, from, to));
    }
}
