package com.medicalerp.billing.service;

import com.medicalerp.billing.dto.BillingDtos;
import com.medicalerp.billing.entity.InvoiceStatus;
import com.medicalerp.billing.entity.PaymentMethod;
import com.medicalerp.billing.repository.InvoiceRepository;
import com.medicalerp.billing.repository.PaymentRepository;
import com.medicalerp.billing.repository.RefundRepository;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Read-only financial reporting. Every method re-checks branch or organization scope. */
@Service
public class FinanceReportService {

    private final InvoiceRepository invoiceRepository;
    private final PaymentRepository paymentRepository;
    private final RefundRepository refundRepository;
    private final BranchRepository branchRepository;
    private final OrganizationRepository organizationRepository;

    public FinanceReportService(InvoiceRepository invoiceRepository,
                                PaymentRepository paymentRepository,
                                RefundRepository refundRepository,
                                BranchRepository branchRepository,
                                OrganizationRepository organizationRepository) {
        this.invoiceRepository = invoiceRepository;
        this.paymentRepository = paymentRepository;
        this.refundRepository = refundRepository;
        this.branchRepository = branchRepository;
        this.organizationRepository = organizationRepository;
    }

    @Transactional(readOnly = true)
    public BillingDtos.DailyCollectionResponse dailyCollection(Long branchId, LocalDate date) {
        requireBranch(branchId);
        SecurityUtils.assertBranchAccess(branchId);
        LocalDate day = date == null ? LocalDate.now(ZoneOffset.UTC) : date;
        Instant from = day.atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant to = day.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();

        BigDecimal gross = money(paymentRepository.sumAmountByBranchAndPeriod(branchId, from, to));
        long paymentCount = paymentRepository.countByBranchAndPeriod(branchId, from, to);
        BigDecimal refunded = money(refundRepository.sumAmountByBranchAndPeriod(branchId, from, to));
        List<BillingDtos.MethodTotal> byMethod = new ArrayList<>();
        for (Object[] row : paymentRepository.summarizeByMethod(branchId, from, to)) {
            byMethod.add(new BillingDtos.MethodTotal(
                    (PaymentMethod) row[0],
                    ((Number) row[1]).longValue(),
                    money((BigDecimal) row[2])));
        }
        return new BillingDtos.DailyCollectionResponse(
                branchId, day, paymentCount, gross, refunded, money(gross.subtract(refunded)), byMethod);
    }

    @Transactional(readOnly = true)
    public BillingDtos.OutstandingResponse outstanding(Long branchId) {
        requireBranch(branchId);
        SecurityUtils.assertBranchAccess(branchId);
        BigDecimal total = money(invoiceRepository.sumOutstandingByBranch(branchId, InvoiceStatus.CANCELLED));
        long invoiceCount = invoiceRepository.countOutstandingByBranch(branchId, InvoiceStatus.CANCELLED);
        String currency = branchRepository.findById(branchId)
                .map(branch -> branch.getOrganization().getCurrency())
                .orElse(null);
        return new BillingDtos.OutstandingResponse(branchId, Instant.now(), invoiceCount, total, currency);
    }

    @Transactional(readOnly = true)
    public BillingDtos.BranchSummaryResponse branchSummary(Long branchId, LocalDate from, LocalDate to) {
        requireBranch(branchId);
        SecurityUtils.assertBranchAccess(branchId);
        Branch branch = branchRepository.findById(branchId)
                .orElseThrow(() -> ApiException.notFound("Branch"));
        DateRange range = range(from, to);
        return toBranchSummary(branch, range, aggregateBranch(branchId, range));
    }

    @Transactional(readOnly = true)
    public BillingDtos.OrganizationSummaryResponse organizationSummary(LocalDate from, LocalDate to) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        boolean administrator = principal.hasRole(RoleCodes.SUPER_ADMIN)
                || principal.hasRole(RoleCodes.ORGANIZATION_ADMIN);
        boolean permitted = principal.hasPermission(Permissions.REPORT_ORG_READ)
                || principal.hasPermission(Permissions.FINANCE_REPORT_READ);
        if (!administrator || !permitted) {
            throw ApiException.denied("Organization-wide financial reporting requires REPORT_ORG_READ "
                    + "or FINANCE_REPORT_READ plus a SUPER_ADMIN or ORGANIZATION_ADMIN role");
        }

        Long organizationId = principal.getOrganizationId();
        SecurityUtils.assertOrganizationAccess(organizationId);
        Organization organization = organizationRepository.findById(organizationId)
                .orElseThrow(() -> ApiException.notFound("Organization"));
        DateRange range = range(from, to);

        Map<Long, Totals> totalsByBranch = new LinkedHashMap<>();
        for (Object[] row : invoiceRepository.summarizeByBranch(
                organizationId, range.fromInstant(), range.toInstant(), InvoiceStatus.CANCELLED)) {
            Totals totals = totalsByBranch.computeIfAbsent(((Number) row[0]).longValue(), id -> new Totals());
            totals.invoiceCount = ((Number) row[1]).longValue();
            totals.invoicedTotal = money((BigDecimal) row[2]);
            totals.discountTotal = money((BigDecimal) row[3]);
            totals.taxTotal = money((BigDecimal) row[4]);
        }
        for (Object[] row : paymentRepository.summarizeByBranch(
                organizationId, range.fromInstant(), range.toInstant())) {
            Totals totals = totalsByBranch.computeIfAbsent(((Number) row[0]).longValue(), id -> new Totals());
            totals.paymentCount = ((Number) row[1]).longValue();
            totals.collectedTotal = money((BigDecimal) row[2]);
        }
        for (Object[] row : refundRepository.summarizeByBranch(
                organizationId, range.fromInstant(), range.toInstant())) {
            Totals totals = totalsByBranch.computeIfAbsent(((Number) row[0]).longValue(), id -> new Totals());
            totals.refundedTotal = money((BigDecimal) row[2]);
        }
        for (Object[] row : invoiceRepository.outstandingByBranch(organizationId, InvoiceStatus.CANCELLED)) {
            Totals totals = totalsByBranch.computeIfAbsent(((Number) row[0]).longValue(), id -> new Totals());
            totals.outstandingBalance = money((BigDecimal) row[2]);
        }

        List<BillingDtos.BranchSummaryResponse> branches = new ArrayList<>();
        List<Branch> organizationBranches = branchRepository.findByOrganizationIdOrderByNameAsc(organizationId);
        for (Branch branch : organizationBranches) {
            Totals totals = totalsByBranch.get(branch.getId());
            branches.add(toBranchSummary(branch, range, totals == null ? new Totals() : totals));
        }

        Totals organizationTotals = new Totals();
        for (Totals totals : totalsByBranch.values()) {
            organizationTotals.invoiceCount += totals.invoiceCount;
            organizationTotals.paymentCount += totals.paymentCount;
            organizationTotals.invoicedTotal = organizationTotals.invoicedTotal.add(totals.invoicedTotal);
            organizationTotals.discountTotal = organizationTotals.discountTotal.add(totals.discountTotal);
            organizationTotals.taxTotal = organizationTotals.taxTotal.add(totals.taxTotal);
            organizationTotals.collectedTotal = organizationTotals.collectedTotal.add(totals.collectedTotal);
            organizationTotals.refundedTotal = organizationTotals.refundedTotal.add(totals.refundedTotal);
            organizationTotals.outstandingBalance = organizationTotals.outstandingBalance.add(totals.outstandingBalance);
        }

        return new BillingDtos.OrganizationSummaryResponse(
                organization.getId(),
                organization.getName(),
                range.from(),
                range.to(),
                organizationTotals.invoiceCount,
                organizationTotals.paymentCount,
                money(organizationTotals.invoicedTotal),
                money(organizationTotals.discountTotal),
                money(organizationTotals.taxTotal),
                money(organizationTotals.collectedTotal),
                money(organizationTotals.refundedTotal),
                money(organizationTotals.collectedTotal.subtract(organizationTotals.refundedTotal)),
                money(organizationTotals.outstandingBalance),
                branches);
    }

    private BillingDtos.BranchSummaryResponse toBranchSummary(Branch branch, DateRange range, Totals totals) {
        return new BillingDtos.BranchSummaryResponse(
                branch.getId(),
                branch.getCode(),
                branch.getName(),
                range.from(),
                range.to(),
                totals.invoiceCount,
                totals.paymentCount,
                money(totals.invoicedTotal),
                money(totals.discountTotal),
                money(totals.taxTotal),
                money(totals.collectedTotal),
                money(totals.refundedTotal),
                money(totals.collectedTotal.subtract(totals.refundedTotal)),
                money(totals.outstandingBalance));
    }

    private Totals aggregateBranch(Long branchId, DateRange range) {
        Totals totals = new Totals();
        totals.invoiceCount = invoiceRepository.countByBranchAndPeriod(
                branchId, range.fromInstant(), range.toInstant(), InvoiceStatus.CANCELLED);
        totals.invoicedTotal = money(invoiceRepository.sumTotalByBranchAndPeriod(
                branchId, range.fromInstant(), range.toInstant(), InvoiceStatus.CANCELLED));
        totals.discountTotal = money(invoiceRepository.sumDiscountByBranchAndPeriod(
                branchId, range.fromInstant(), range.toInstant(), InvoiceStatus.CANCELLED));
        totals.taxTotal = money(invoiceRepository.sumTaxByBranchAndPeriod(
                branchId, range.fromInstant(), range.toInstant(), InvoiceStatus.CANCELLED));
        totals.paymentCount = paymentRepository.countByBranchAndPeriod(
                branchId, range.fromInstant(), range.toInstant());
        totals.collectedTotal = money(paymentRepository.sumAmountByBranchAndPeriod(
                branchId, range.fromInstant(), range.toInstant()));
        totals.refundedTotal = money(refundRepository.sumAmountByBranchAndPeriod(
                branchId, range.fromInstant(), range.toInstant()));
        totals.outstandingBalance = money(invoiceRepository.sumOutstandingByBranch(
                branchId, InvoiceStatus.CANCELLED));
        return totals;
    }

    private DateRange range(LocalDate from, LocalDate to) {
        LocalDate end = to == null ? LocalDate.now(ZoneOffset.UTC) : to;
        LocalDate start = from == null ? end.withDayOfMonth(1) : from;
        if (start.isAfter(end)) {
            throw ApiException.badRequest("from must not be after to");
        }
        return new DateRange(
                start,
                end,
                start.atStartOfDay(ZoneOffset.UTC).toInstant(),
                end.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant());
    }

    private void requireBranch(Long branchId) {
        if (branchId == null) {
            throw ApiException.badRequest("branchId is required");
        }
    }

    private static BigDecimal money(BigDecimal value) {
        return (value == null ? BigDecimal.ZERO : value).setScale(2, RoundingMode.HALF_UP);
    }

    private record DateRange(LocalDate from, LocalDate to, Instant fromInstant, Instant toInstant) {}

    private static final class Totals {
        private long invoiceCount;
        private long paymentCount;
        private BigDecimal invoicedTotal = BigDecimal.ZERO;
        private BigDecimal discountTotal = BigDecimal.ZERO;
        private BigDecimal taxTotal = BigDecimal.ZERO;
        private BigDecimal collectedTotal = BigDecimal.ZERO;
        private BigDecimal refundedTotal = BigDecimal.ZERO;
        private BigDecimal outstandingBalance = BigDecimal.ZERO;
    }
}
