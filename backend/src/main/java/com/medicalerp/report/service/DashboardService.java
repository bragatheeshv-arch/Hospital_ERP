package com.medicalerp.report.service;

import com.medicalerp.report.dto.ReportDtos.BranchDashboardDto;
import com.medicalerp.report.dto.ReportDtos.SuperAdminDashboardDto;
import com.medicalerp.security.SecurityUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;

/**
 * Composes the two dashboard payloads from independent native aggregates.
 * Each figure is fetched separately so one missing table cannot blank the page.
 */
@Service
@Transactional(readOnly = true)
public class DashboardService {

    private final ReportQueryService queries;

    public DashboardService(ReportQueryService queries) {
        this.queries = queries;
    }

    public SuperAdminDashboardDto organizationDashboard(LocalDate from, LocalDate to) {
        LocalDate start = ReportQueryService.orDefaultFrom(from);
        LocalDate end = ReportQueryService.orDefaultTo(to);
        ReportQueryService.requireValidRange(start, end);

        Long orgId = SecurityUtils.currentOrgId();
        return new SuperAdminDashboardDto(
                queries.countBranches(orgId, false),
                queries.countBranches(orgId, true),
                queries.countPatients(orgId, null),
                queries.countNewPatients(orgId, null, start, end),
                queries.countAppointments(orgId, null, start, end),
                queries.countAppointmentsByStatus(orgId, null, start, end, "COMPLETED"),
                queries.countPendingAppointments(orgId, null, start, end),
                queries.countActiveStaff(orgId),
                queries.pharmacySales(orgId, start, end),
                queries.countLabRequests(orgId, null, start, end),
                queries.revenue(orgId, null, start, end),
                queries.outstanding(orgId, null, start, end));
    }

    public BranchDashboardDto branchDashboard(Long branchId, LocalDate from, LocalDate to) {
        LocalDate start = ReportQueryService.orDefaultFrom(from);
        LocalDate end = ReportQueryService.orDefaultTo(to);
        ReportQueryService.requireValidRange(start, end);

        Long resolved = queries.resolveBranchScope(branchId);
        Long orgId = SecurityUtils.currentOrgId();
        LocalDate today = LocalDate.now();

        return new BranchDashboardDto(
                queries.todaysAppointments(orgId, resolved, today),
                queries.countPatients(orgId, resolved),
                queries.countNewPatients(orgId, resolved, start, end),
                queries.pendingConsultations(orgId, resolved),
                queries.pendingLabTests(orgId, resolved),
                queries.lowStockCount(orgId, resolved),
                queries.expiringProducts(orgId, resolved),
                queries.billedOn(orgId, resolved, today),
                queries.pendingBalance(orgId, resolved));
    }
}
