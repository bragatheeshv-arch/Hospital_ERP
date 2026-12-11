package com.medicalerp.billing.repository;

import com.medicalerp.billing.entity.Refund;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public interface RefundRepository extends JpaRepository<Refund, Long> {

    @Query("select coalesce(sum(r.amount), 0) from Refund r where r.invoiceId = :invoiceId")
    BigDecimal sumAmountByInvoiceId(@Param("invoiceId") Long invoiceId);

    List<Refund> findByInvoiceIdOrderByRefundedAtAscIdAsc(Long invoiceId);

    @Query("""
            select sum(r.amount) from Refund r
            where r.branchId = :branchId
              and r.refundedAt >= :from and r.refundedAt < :to
            """)
    BigDecimal sumAmountByBranchAndPeriod(@Param("branchId") Long branchId,
                                          @Param("from") Instant from,
                                          @Param("to") Instant to);

    @Query("""
            select count(r) from Refund r
            where r.branchId = :branchId
              and r.refundedAt >= :from and r.refundedAt < :to
            """)
    long countByBranchAndPeriod(@Param("branchId") Long branchId,
                                @Param("from") Instant from,
                                @Param("to") Instant to);

    @Query("""
            select sum(r.amount) from Refund r
            where r.organizationId = :organizationId
              and r.refundedAt >= :from and r.refundedAt < :to
            """)
    BigDecimal sumAmountByOrganizationAndPeriod(@Param("organizationId") Long organizationId,
                                                @Param("from") Instant from,
                                                @Param("to") Instant to);

    @Query("""
            select r.branchId, count(r), sum(r.amount) from Refund r
            where r.organizationId = :organizationId
              and r.refundedAt >= :from and r.refundedAt < :to
            group by r.branchId
            """)
    List<Object[]> summarizeByBranch(@Param("organizationId") Long organizationId,
                                     @Param("from") Instant from,
                                     @Param("to") Instant to);
}
