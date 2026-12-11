package com.medicalerp.billing.repository;

import com.medicalerp.billing.entity.Payment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface PaymentRepository extends JpaRepository<Payment, Long>, JpaSpecificationExecutor<Payment> {

    boolean existsByReceiptNumber(String receiptNumber);

    Optional<Payment> findFirstByReceiptNumberStartingWithOrderByReceiptNumberDesc(String prefix);

    boolean existsByInvoiceId(Long invoiceId);

    List<Payment> findByInvoiceIdOrderByReceivedAtAscIdAsc(Long invoiceId);

    @Query("""
            select sum(p.amount) from Payment p
            where p.branchId = :branchId
              and p.receivedAt >= :from and p.receivedAt < :to
            """)
    BigDecimal sumAmountByBranchAndPeriod(@Param("branchId") Long branchId,
                                          @Param("from") Instant from,
                                          @Param("to") Instant to);

    @Query("""
            select count(p) from Payment p
            where p.branchId = :branchId
              and p.receivedAt >= :from and p.receivedAt < :to
            """)
    long countByBranchAndPeriod(@Param("branchId") Long branchId,
                                @Param("from") Instant from,
                                @Param("to") Instant to);

    @Query("""
            select sum(p.amount) from Payment p
            where p.organizationId = :organizationId
              and p.receivedAt >= :from and p.receivedAt < :to
            """)
    BigDecimal sumAmountByOrganizationAndPeriod(@Param("organizationId") Long organizationId,
                                                @Param("from") Instant from,
                                                @Param("to") Instant to);

    @Query("""
            select p.branchId, count(p), sum(p.amount) from Payment p
            where p.organizationId = :organizationId
              and p.receivedAt >= :from and p.receivedAt < :to
            group by p.branchId
            """)
    List<Object[]> summarizeByBranch(@Param("organizationId") Long organizationId,
                                     @Param("from") Instant from,
                                     @Param("to") Instant to);

    @Query("""
            select p.method, count(p), sum(p.amount) from Payment p
            where p.branchId = :branchId
              and p.receivedAt >= :from and p.receivedAt < :to
            group by p.method
            order by p.method
            """)
    List<Object[]> summarizeByMethod(@Param("branchId") Long branchId,
                                     @Param("from") Instant from,
                                     @Param("to") Instant to);
}
