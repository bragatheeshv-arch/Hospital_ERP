package com.medicalerp.report.service;

import com.medicalerp.common.exception.ApiException;
import com.medicalerp.report.dto.ReportDtos.AppointmentStatusCount;
import com.medicalerp.report.dto.ReportDtos.AuditActionCount;
import com.medicalerp.report.dto.ReportDtos.BranchComparisonRow;
import com.medicalerp.report.dto.ReportDtos.DepartmentActivityRow;
import com.medicalerp.report.dto.ReportDtos.FinancialSummaryDto;
import com.medicalerp.report.dto.ReportDtos.MonthlySeriesPoint;
import com.medicalerp.security.SecurityUtils;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import jakarta.persistence.Query;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * All report figures are computed by native SQL against tables owned by other
 * lanes. Nothing here references their JPA entities, so this package compiles
 * independently of every other lane.
 *
 * <p>Resilience contract: every aggregate runs in its OWN transaction
 * (REQUIRES_NEW). A missing table/column (a lane that has not landed yet)
 * yields 0 / an empty list and one WARN log per query name — dashboards keep
 * serving while the system is built up in migration order V3..V9. Per-query
 * transactions matter: a failed native query inside a shared transaction
 * marks it rollback-only, and catching the exception does not clear that
 * (the request then dies at commit with UnexpectedRollbackException).</p>
 */
@Service
public class ReportQueryService {

    private static final Logger log = LoggerFactory.getLogger(ReportQueryService.class);

    private static final BigDecimal ZERO = BigDecimal.ZERO;
    private static final DateTimeFormatter MONTH_KEY = DateTimeFormatter.ofPattern("yyyy-MM");

    /** Inventory heuristics; business constants, not query results. */
    private static final int LOW_STOCK_THRESHOLD = 10;
    private static final int EXPIRY_WINDOW_DAYS = 90;

    private static final String ORG_SCOPE =
            "branch_id IN (SELECT id FROM branches WHERE organization_id = :orgId)";

    @PersistenceContext
    private EntityManager em;

    private final PlatformTransactionManager txManager;

    public ReportQueryService(PlatformTransactionManager txManager) {
        this.txManager = txManager;
    }

    /** Query names already logged, so a broken table warns once instead of per request. */
    private final Set<String> warned = ConcurrentHashMap.newKeySet();

    // ------------------------------------------------------------------
    // Scope / security resolution
    // ------------------------------------------------------------------

    /**
     * Resolves the effective branch for a branch-capable report.
     * SUPER_ADMIN + null => org-wide (null). Everyone else + null => home branch.
     * A supplied branch id is always validated against the principal's assignments.
     */
    public Long resolveBranchScope(Long branchId) {
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
            return branchId;
        }
        if (SecurityUtils.isSuperAdmin()) {
            return null;
        }
        Long fallback = SecurityUtils.requireDefaultBranch();
        SecurityUtils.assertBranchAccess(fallback);
        return fallback;
    }

    public static LocalDate orDefaultFrom(LocalDate from) {
        return from != null ? from : LocalDate.now().withDayOfMonth(1);
    }

    public static LocalDate orDefaultTo(LocalDate to) {
        return to != null ? to : LocalDate.now();
    }

    public static void requireValidRange(LocalDate from, LocalDate to) {
        if (from.isAfter(to)) {
            throw ApiException.badRequest("'from' must be on or before 'to'");
        }
    }

    private String scopeSql(Long branchId) {
        return branchId != null ? "branch_id = :branchId" : ORG_SCOPE;
    }

    /** Only the scope parameter actually present in the SQL is bound. */
    private Map<String, Object> scopeParams(Long orgId, Long branchId) {
        Map<String, Object> params = new LinkedHashMap<>();
        if (branchId != null) {
            params.put("branchId", branchId);
        } else {
            params.put("orgId", orgId);
        }
        return params;
    }

    // ------------------------------------------------------------------
    // Organization dashboard aggregates
    // ------------------------------------------------------------------

    public long countBranches(Long orgId, boolean activeOnly) {
        String sql = "SELECT COUNT(*) FROM branches WHERE organization_id = :orgId"
                + (activeOnly ? " AND active = 1" : "");
        return count(activeOnly ? "branches.active" : "branches.total", sql, params("orgId", orgId));
    }

    public long countPatients(Long orgId, Long branchId) {
        return count("patients.total",
                "SELECT COUNT(*) FROM patients WHERE " + scopeSql(branchId),
                scopeParams(orgId, branchId));
    }

    public long countNewPatients(Long orgId, Long branchId, LocalDate from, LocalDate to) {
        return count("patients.new",
                "SELECT COUNT(*) FROM patients WHERE " + scopeSql(branchId)
                        + " AND DATE(created_at) BETWEEN :from AND :to",
                withDates(scopeParams(orgId, branchId), from, to));
    }

    public long countAppointments(Long orgId, Long branchId, LocalDate from, LocalDate to) {
        return count("appointments.total",
                "SELECT COUNT(*) FROM appointments WHERE " + scopeSql(branchId)
                        + " AND appointment_date BETWEEN :from AND :to",
                withDates(scopeParams(orgId, branchId), from, to));
    }

    public long countAppointmentsByStatus(Long orgId, Long branchId, LocalDate from, LocalDate to,
                                          String status) {
        return count("appointments.completed",
                "SELECT COUNT(*) FROM appointments WHERE " + scopeSql(branchId)
                        + " AND appointment_date BETWEEN :from AND :to AND status = :status",
                withDates(scopeParams(orgId, branchId), from, to, "status", status));
    }

    public long countPendingAppointments(Long orgId, Long branchId, LocalDate from, LocalDate to) {
        return count("appointments.pending",
                "SELECT COUNT(*) FROM appointments WHERE " + scopeSql(branchId)
                        + " AND appointment_date BETWEEN :from AND :to"
                        + " AND status NOT IN ('COMPLETED', 'CANCELLED', 'NO_SHOW')",
                withDates(scopeParams(orgId, branchId), from, to));
    }

    public long countActiveStaff(Long orgId) {
        return count("employees.active",
                "SELECT COUNT(*) FROM employees WHERE " + ORG_SCOPE
                        + " AND employment_status NOT IN ('TERMINATED', 'RESIGNED')",
                params("orgId", orgId));
    }

    /**
     * Pharmacy sales from the dispensing ledger (dispensings.total_amount),
     * falling back to PHARMACY-typed invoice lines. Both shapes exist in the
     * V6/V7 schema; the dispensing ledger is the direct sales record.
     */
    public BigDecimal pharmacySales(Long orgId, LocalDate from, LocalDate to) {
        Map<String, Object> p = withDates(params("orgId", orgId), from, to);
        List<String> candidates = List.of(
                "SELECT COALESCE(SUM(total_amount), 0) FROM dispensings WHERE " + ORG_SCOPE
                        + " AND DATE(dispensed_at) BETWEEN :from AND :to",
                "SELECT COALESCE(SUM(i.line_total), 0) FROM invoice_items i"
                        + " JOIN invoices inv ON inv.id = i.invoice_id"
                        + " WHERE inv.branch_id IN (SELECT id FROM branches WHERE organization_id = :orgId)"
                        + " AND i.item_type = 'PHARMACY' AND DATE(inv.issued_at) BETWEEN :from AND :to"
        );
        return firstSum("pharmacy.sales", candidates, p);
    }

    public long countLabRequests(Long orgId, Long branchId, LocalDate from, LocalDate to) {
        return count("lab.requests",
                "SELECT COUNT(*) FROM lab_requests WHERE " + scopeSql(branchId)
                        + " AND DATE(requested_at) BETWEEN :from AND :to",
                withDates(scopeParams(orgId, branchId), from, to));
    }

    public BigDecimal revenue(Long orgId, Long branchId, LocalDate from, LocalDate to) {
        return sum("revenue.collected",
                "SELECT COALESCE(SUM(amount), 0) FROM payments WHERE " + scopeSql(branchId)
                        + " AND DATE(received_at) BETWEEN :from AND :to",
                withDates(scopeParams(orgId, branchId), from, to));
    }

    public BigDecimal outstanding(Long orgId, Long branchId, LocalDate from, LocalDate to) {
        return sum("revenue.outstanding",
                "SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE " + scopeSql(branchId)
                        + " AND DATE(issued_at) BETWEEN :from AND :to AND balance_due > 0",
                withDates(scopeParams(orgId, branchId), from, to));
    }

    // ------------------------------------------------------------------
    // Branch dashboard aggregates (branchId null => org-wide for SUPER_ADMIN)
    // ------------------------------------------------------------------

    public long todaysAppointments(Long orgId, Long branchId, LocalDate day) {
        return count("appointments.today",
                "SELECT COUNT(*) FROM appointments WHERE " + scopeSql(branchId)
                        + " AND appointment_date = :day",
                paramsWithDate(scopeParams(orgId, branchId), "day", day));
    }

    public long pendingConsultations(Long orgId, Long branchId) {
        return count("consultations.pending",
                "SELECT COUNT(*) FROM consultations WHERE " + scopeSql(branchId)
                        + " AND status NOT IN ('COMPLETED', 'CANCELLED', 'CLOSED')",
                scopeParams(orgId, branchId));
    }

    public long pendingLabTests(Long orgId, Long branchId) {
        return count("lab.pending",
                "SELECT COUNT(*) FROM lab_requests WHERE " + scopeSql(branchId)
                        + " AND status NOT IN ('COMPLETED', 'CANCELLED', 'RELEASED')",
                scopeParams(orgId, branchId));
    }

    public long lowStockCount(Long orgId, Long branchId) {
        String sql = "SELECT COUNT(*) FROM ("
                + "SELECT medicine_id FROM medicine_batches WHERE " + scopeSql(branchId)
                + " GROUP BY medicine_id HAVING COALESCE(SUM(quantity_on_hand), 0) < " + LOW_STOCK_THRESHOLD
                + ") low_stock";
        return count("inventory.lowStock", sql, scopeParams(orgId, branchId));
    }

    public long expiringProducts(Long orgId, Long branchId) {
        String sql = "SELECT COUNT(*) FROM medicine_batches WHERE " + scopeSql(branchId)
                + " AND quantity_on_hand > 0"
                + " AND expiry_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL "
                + EXPIRY_WINDOW_DAYS + " DAY)";
        return count("inventory.expiring", sql, scopeParams(orgId, branchId));
    }

    public BigDecimal billedOn(Long orgId, Long branchId, LocalDate day) {
        return sum("billing.today",
                "SELECT COALESCE(SUM(total_amount), 0) FROM invoices WHERE " + scopeSql(branchId)
                        + " AND DATE(issued_at) = :day",
                paramsWithDate(scopeParams(orgId, branchId), "day", day));
    }

    public BigDecimal pendingBalance(Long orgId, Long branchId) {
        return sum("billing.pending",
                "SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE " + scopeSql(branchId)
                        + " AND balance_due > 0",
                scopeParams(orgId, branchId));
    }

    // ------------------------------------------------------------------
    // Branch comparison
    // ------------------------------------------------------------------

    public List<BranchComparisonRow> branchComparison(LocalDate from, LocalDate to) {
        LocalDate start = orDefaultFrom(from);
        LocalDate end = orDefaultTo(to);
        requireValidRange(start, end);

        Long orgId = SecurityUtils.currentOrgId();
        boolean superAdmin = SecurityUtils.isSuperAdmin();
        List<Long> allowedBranchIds = superAdmin
                ? List.of()
                : new ArrayList<>(new LinkedHashSet<>(SecurityUtils.currentPrincipal().getBranchIds()));
        if (!superAdmin && allowedBranchIds.isEmpty()) {
            return List.of();
        }

        Map<String, Object> branchParams = params("orgId", orgId);
        String branchSql = "SELECT id, name FROM branches WHERE organization_id = :orgId";
        if (!superAdmin) {
            branchSql += " AND id IN (:branchIds)";
            branchParams.put("branchIds", allowedBranchIds);
        }
        branchSql += " ORDER BY name";

        List<Object[]> branchRows = rows("branches.comparison.list", branchSql, branchParams);
        if (branchRows.isEmpty()) {
            return List.of();
        }

        String aggregateScope = superAdmin
                ? "branch_id IN (SELECT id FROM branches WHERE organization_id = :orgId)"
                : "branch_id IN (:branchIds)";
        Map<String, Object> aggregateParams = params("orgId", orgId);
        if (!superAdmin) {
            aggregateParams.put("branchIds", allowedBranchIds);
        }
        Map<String, Object> dateParams = withDates(aggregateParams, start, end);

        Map<Long, Long> patients = countByBranch("branches.comparison.patients",
                "SELECT branch_id, COUNT(*) FROM patients WHERE " + aggregateScope
                        + " AND DATE(created_at) BETWEEN :from AND :to GROUP BY branch_id", dateParams);
        Map<Long, Long> appointments = countByBranch("branches.comparison.appointments",
                "SELECT branch_id, COUNT(*) FROM appointments WHERE " + aggregateScope
                        + " AND appointment_date BETWEEN :from AND :to GROUP BY branch_id", dateParams);
        Map<Long, BigDecimal> revenue = sumByBranch("branches.comparison.revenue",
                "SELECT branch_id, COALESCE(SUM(amount), 0) FROM payments WHERE " + aggregateScope
                        + " AND DATE(received_at) BETWEEN :from AND :to GROUP BY branch_id", dateParams);
        Map<Long, BigDecimal> outstanding = sumByBranch("branches.comparison.outstanding",
                "SELECT branch_id, COALESCE(SUM(balance_due), 0) FROM invoices WHERE " + aggregateScope
                        + " AND DATE(issued_at) BETWEEN :from AND :to AND balance_due > 0 GROUP BY branch_id",
                dateParams);

        List<BranchComparisonRow> result = new ArrayList<>(branchRows.size());
        for (Object[] row : branchRows) {
            Long branchId = asLong(row[0]);
            String branchName = row[1] == null ? null : row[1].toString();
            result.add(new BranchComparisonRow(
                    branchId,
                    branchName,
                    patients.getOrDefault(branchId, 0L),
                    appointments.getOrDefault(branchId, 0L),
                    revenue.getOrDefault(branchId, ZERO),
                    outstanding.getOrDefault(branchId, ZERO)));
        }
        return result;
    }

    // ------------------------------------------------------------------
    // Monthly series
    // ------------------------------------------------------------------

    public List<MonthlySeriesPoint> patientsMonthly(Long branchId, int months) {
        Long resolved = resolveBranchScope(branchId);
        Long orgId = SecurityUtils.currentOrgId();
        int window = clampMonths(months);
        YearMonth startMonth = YearMonth.now().minusMonths(window - 1L);
        LocalDate startDate = startMonth.atDay(1);

        Map<String, Object> p = new LinkedHashMap<>();
        if (resolved != null) {
            p.put("branchId", resolved);
        } else {
            p.put("orgId", orgId);
        }
        p.put("start", startDate);

        String sql = "SELECT DATE_FORMAT(created_at, '%Y-%m') AS month_key, COUNT(*)"
                + " FROM patients WHERE " + scopeSql(resolved)
                + " AND DATE(created_at) >= :start"
                + " GROUP BY DATE_FORMAT(created_at, '%Y-%m')";

        Map<String, BigDecimal> values = new HashMap<>();
        for (Object[] row : rows("patients.monthly", sql, p)) {
            if (row[0] != null) {
                values.put(row[0].toString(), BigDecimal.valueOf(asLong(row[1])));
            }
        }
        return fillSeries(startMonth, window, values);
    }

    public List<MonthlySeriesPoint> revenueMonthly(Long branchId, int months) {
        Long resolved = resolveBranchScope(branchId);
        Long orgId = SecurityUtils.currentOrgId();
        int window = clampMonths(months);
        YearMonth startMonth = YearMonth.now().minusMonths(window - 1L);
        LocalDate startDate = startMonth.atDay(1);

        Map<String, Object> p = new LinkedHashMap<>();
        if (resolved != null) {
            p.put("branchId", resolved);
        } else {
            p.put("orgId", orgId);
        }
        p.put("start", startDate);

        String sql = "SELECT DATE_FORMAT(received_at, '%Y-%m') AS month_key, COALESCE(SUM(amount), 0)"
                + " FROM payments WHERE " + scopeSql(resolved)
                + " AND DATE(received_at) >= :start"
                + " GROUP BY DATE_FORMAT(received_at, '%Y-%m')";

        Map<String, BigDecimal> values = new HashMap<>();
        for (Object[] row : rows("revenue.monthly", sql, p)) {
            if (row[0] != null) {
                values.put(row[0].toString(), asDecimal(row[1]));
            }
        }
        return fillSeries(startMonth, window, values);
    }

    // ------------------------------------------------------------------
    // Breakdowns
    // ------------------------------------------------------------------

    public List<AppointmentStatusCount> appointmentStatusCounts(Long branchId, LocalDate from, LocalDate to) {
        Long resolved = resolveBranchScope(branchId);
        Long orgId = SecurityUtils.currentOrgId();
        LocalDate start = orDefaultFrom(from);
        LocalDate end = orDefaultTo(to);
        requireValidRange(start, end);

        String sql = "SELECT status, COUNT(*) FROM appointments WHERE " + scopeSql(resolved)
                + " AND appointment_date BETWEEN :from AND :to"
                + " GROUP BY status ORDER BY COUNT(*) DESC";
        List<AppointmentStatusCount> result = new ArrayList<>();
        for (Object[] row : rows("appointments.statusBreakdown", sql,
                withDates(scopeParams(orgId, resolved), start, end))) {
            if (row[0] != null) {
                result.add(new AppointmentStatusCount(row[0].toString(), asLong(row[1])));
            }
        }
        return result;
    }

    public List<DepartmentActivityRow> departmentActivity(Long branchId, LocalDate from, LocalDate to) {
        Long resolved = resolveBranchScope(branchId);
        Long orgId = SecurityUtils.currentOrgId();
        LocalDate start = orDefaultFrom(from);
        LocalDate end = orDefaultTo(to);
        requireValidRange(start, end);

        String appointmentScope = resolved != null
                ? "a.branch_id = :branchId"
                : "a.branch_id IN (SELECT id FROM branches WHERE organization_id = :orgId)";
        String sql = "SELECT d.id, d.name, COUNT(a.id),"
                + " COALESCE(SUM(CASE WHEN a.status = 'COMPLETED' THEN 1 ELSE 0 END), 0)"
                + " FROM appointments a LEFT JOIN departments d ON d.id = a.department_id"
                + " WHERE " + appointmentScope
                + " AND a.appointment_date BETWEEN :from AND :to"
                + " GROUP BY d.id, d.name ORDER BY COUNT(a.id) DESC";

        List<DepartmentActivityRow> result = new ArrayList<>();
        for (Object[] row : rows("appointments.departmentActivity", sql,
                withDates(scopeParams(orgId, resolved), start, end))) {
            Long departmentId = row[0] == null ? null : asLong(row[0]);
            String departmentName = row[1] == null ? null : row[1].toString();
            result.add(new DepartmentActivityRow(departmentId, departmentName,
                    asLong(row[2]), asLong(row[3])));
        }
        return result;
    }

    public FinancialSummaryDto financialSummary(Long branchId, LocalDate from, LocalDate to) {
        Long resolved = resolveBranchScope(branchId);
        Long orgId = SecurityUtils.currentOrgId();
        LocalDate start = orDefaultFrom(from);
        LocalDate end = orDefaultTo(to);
        requireValidRange(start, end);

        Map<String, Object> p = withDates(scopeParams(orgId, resolved), start, end);
        String scope = scopeSql(resolved);

        BigDecimal invoiced = sum("financial.invoiced",
                "SELECT COALESCE(SUM(total_amount), 0) FROM invoices WHERE " + scope
                        + " AND DATE(issued_at) BETWEEN :from AND :to", p);
        BigDecimal collected = sum("financial.collected",
                "SELECT COALESCE(SUM(amount), 0) FROM payments WHERE " + scope
                        + " AND DATE(received_at) BETWEEN :from AND :to", p);
        BigDecimal outstanding = sum("financial.outstanding",
                "SELECT COALESCE(SUM(balance_due), 0) FROM invoices WHERE " + scope
                        + " AND DATE(issued_at) BETWEEN :from AND :to AND balance_due > 0", p);
        BigDecimal refunded = sum("financial.refunded",
                "SELECT COALESCE(SUM(total_amount), 0) FROM invoices WHERE " + scope
                        + " AND DATE(issued_at) BETWEEN :from AND :to AND status = 'REFUNDED'", p);

        return new FinancialSummaryDto(invoiced, collected, outstanding, refunded);
    }

    public List<AuditActionCount> auditSummary(Long branchId, LocalDate from, LocalDate to) {
        Long resolved = resolveBranchScope(branchId);
        Long orgId = SecurityUtils.currentOrgId();
        LocalDate start = orDefaultFrom(from);
        LocalDate end = orDefaultTo(to);
        requireValidRange(start, end);

        String sql;
        Map<String, Object> p = new LinkedHashMap<>();
        if (resolved != null) {
            sql = "SELECT action, COUNT(*) FROM audit_logs WHERE branch_id = :branchId"
                    + " AND DATE(created_at) BETWEEN :from AND :to GROUP BY action ORDER BY COUNT(*) DESC";
            p.put("branchId", resolved);
        } else {
            sql = "SELECT action, COUNT(*) FROM audit_logs WHERE organization_id = :orgId"
                    + " AND DATE(created_at) BETWEEN :from AND :to GROUP BY action ORDER BY COUNT(*) DESC";
            p.put("orgId", orgId);
        }
        p.put("from", start);
        p.put("to", end);

        List<AuditActionCount> result = new ArrayList<>();
        for (Object[] row : rows("audit.summary", sql, p)) {
            if (row[0] != null) {
                result.add(new AuditActionCount(row[0].toString(), asLong(row[1])));
            }
        }
        return result;
    }

    // ------------------------------------------------------------------
    // Native query plumbing
    // ------------------------------------------------------------------

    private long count(String name, String sql, Map<String, Object> params) {
        try {
            return asLong(inQueryTx(() -> query(sql, params).getSingleResult()));
        } catch (RuntimeException ex) {
            warnOnce(name, ex);
            return 0L;
        }
    }

    private BigDecimal sum(String name, String sql, Map<String, Object> params) {
        try {
            return asDecimal(inQueryTx(() -> query(sql, params).getSingleResult()));
        } catch (RuntimeException ex) {
            warnOnce(name, ex);
            return ZERO;
        }
    }

    private BigDecimal firstSum(String name, List<String> sqls, Map<String, Object> params) {
        RuntimeException last = null;
        for (String sql : sqls) {
            try {
                return asDecimal(inQueryTx(() -> query(sql, params).getSingleResult()));
            } catch (RuntimeException ex) {
                last = ex;
            }
        }
        warnOnce(name, last);
        return ZERO;
    }

    @SuppressWarnings("unchecked")
    private List<Object[]> rows(String name, String sql, Map<String, Object> params) {
        try {
            return inQueryTx(() -> (List<Object[]>) query(sql, params).getResultList());
        } catch (RuntimeException ex) {
            warnOnce(name, ex);
            return List.of();
        }
    }

    /** Runs one native query in its own read-only transaction so a SQL failure rolls back only itself. */
    private <T> T inQueryTx(Supplier<T> work) {
        DefaultTransactionDefinition definition = new DefaultTransactionDefinition();
        definition.setPropagationBehavior(DefaultTransactionDefinition.PROPAGATION_REQUIRES_NEW);
        definition.setReadOnly(true);
        return new TransactionTemplate(txManager, definition).execute(status -> work.get());
    }

    private Query query(String sql, Map<String, Object> params) {
        Query query = em.createNativeQuery(sql);
        params.forEach((key, value) -> query.setParameter(key, value));
        return query;
    }

    private void warnOnce(String name, RuntimeException ex) {
        if (warned.add(name)) {
            log.warn("Report aggregate '{}' unavailable; serving fallback (cause: {}).",
                    name, ex == null ? "no supported schema shape" : ex.getClass().getSimpleName()
                            + ": " + ex.getMessage());
        }
    }

    private Map<Long, Long> countByBranch(String name, String sql, Map<String, Object> params) {
        Map<Long, Long> values = new HashMap<>();
        for (Object[] row : rows(name, sql, params)) {
            if (row[0] != null) {
                values.put(asLong(row[0]), asLong(row[1]));
            }
        }
        return values;
    }

    private Map<Long, BigDecimal> sumByBranch(String name, String sql, Map<String, Object> params) {
        Map<Long, BigDecimal> values = new HashMap<>();
        for (Object[] row : rows(name, sql, params)) {
            if (row[0] != null) {
                values.put(asLong(row[0]), asDecimal(row[1]));
            }
        }
        return values;
    }

    private List<MonthlySeriesPoint> fillSeries(YearMonth startMonth, int window,
                                                Map<String, BigDecimal> values) {
        List<MonthlySeriesPoint> series = new ArrayList<>(window);
        for (int i = 0; i < window; i++) {
            YearMonth month = startMonth.plusMonths(i);
            String key = month.format(MONTH_KEY);
            series.add(new MonthlySeriesPoint(key, values.getOrDefault(key, ZERO)));
        }
        return series;
    }

    private static int clampMonths(int months) {
        if (months < 1) return 1;
        return Math.min(months, 36);
    }

    private static long asLong(Object value) {
        return value instanceof Number number ? number.longValue() : 0L;
    }

    private static BigDecimal asDecimal(Object value) {
        if (value == null) return ZERO;
        if (value instanceof BigDecimal decimal) return decimal;
        return new BigDecimal(value.toString());
    }

    private static Map<String, Object> params(Object... pairs) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (int i = 0; i + 1 < pairs.length; i += 2) {
            map.put((String) pairs[i], pairs[i + 1]);
        }
        return map;
    }

    private static Map<String, Object> withDates(Map<String, Object> base, LocalDate from, LocalDate to) {
        Map<String, Object> map = new LinkedHashMap<>(base);
        map.put("from", from);
        map.put("to", to);
        return map;
    }

    private static Map<String, Object> withDates(Map<String, Object> base, LocalDate from, LocalDate to,
                                                 String extraKey, Object extraValue) {
        Map<String, Object> map = withDates(base, from, to);
        map.put(extraKey, extraValue);
        return map;
    }

    private static Map<String, Object> paramsWithDate(Map<String, Object> base, String key, LocalDate value) {
        Map<String, Object> map = new LinkedHashMap<>(base);
        map.put(key, value);
        return map;
    }
}
