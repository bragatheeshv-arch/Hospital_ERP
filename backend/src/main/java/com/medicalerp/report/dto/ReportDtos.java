package com.medicalerp.report.dto;

import java.math.BigDecimal;

/**
 * Read-only response shapes for reports and dashboards.
 * Every numeric field is produced by a native SQL aggregate at request time.
 */
public final class ReportDtos {

    private ReportDtos() {}

    public record SuperAdminDashboardDto(
            long totalBranches,
            long activeBranches,
            long totalPatients,
            long newPatients,
            long totalAppointments,
            long completedAppointments,
            long pendingAppointments,
            long totalStaff,
            BigDecimal totalPharmacySales,
            long totalLabRequests,
            BigDecimal totalRevenue,
            BigDecimal outstandingPayments) {}

    public record BranchDashboardDto(
            long todaysAppointments,
            long totalPatients,
            long newPatients,
            long pendingConsultations,
            long pendingLabTests,
            long lowStockCount,
            long expiringProducts,
            BigDecimal todaysBilling,
            BigDecimal pendingPayments) {}

    public record BranchComparisonRow(
            Long branchId,
            String branchName,
            long patients,
            long appointments,
            BigDecimal revenue,
            BigDecimal outstanding) {}

    /** One point of a monthly series; month is ISO {@code yyyy-MM}. */
    public record MonthlySeriesPoint(String month, BigDecimal value) {}

    public record AppointmentStatusCount(String status, long count) {}

    public record DepartmentActivityRow(
            Long departmentId,
            String departmentName,
            long appointments,
            long completedAppointments) {}

    public record FinancialSummaryDto(
            BigDecimal invoiced,
            BigDecimal collected,
            BigDecimal outstanding,
            BigDecimal refunded) {}

    /** Audit action rollup used by {@code GET /reports/audit-summary}. */
    public record AuditActionCount(String action, long count) {}
}
