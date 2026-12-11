package com.medicalerp.billing.repository;

import com.medicalerp.billing.entity.Invoice;
import com.medicalerp.billing.entity.InvoiceStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface InvoiceRepository extends JpaRepository<Invoice, Long>, JpaSpecificationExecutor<Invoice> {

    boolean existsByInvoiceNumber(String invoiceNumber);

    Optional<Invoice> findByInvoiceNumber(String invoiceNumber);

    Optional<Invoice> findFirstByInvoiceNumberStartingWithOrderByInvoiceNumberDesc(String prefix);

    long countByBranchIdAndStatus(Long branchId, InvoiceStatus status);

    /** Row lock used by payment, refund and cancellation so money invariants hold under concurrency. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from Invoice i where i.id = :id")
    Optional<Invoice> findByIdForUpdate(@Param("id") Long id);

    @Query("""
            select sum(i.totalAmount) from Invoice i
            where i.branchId = :branchId
              and i.status <> :cancelled
              and i.issuedAt >= :from and i.issuedAt < :to
            """)
    BigDecimal sumTotalByBranchAndPeriod(@Param("branchId") Long branchId,
                                         @Param("from") Instant from,
                                         @Param("to") Instant to,
                                         @Param("cancelled") InvoiceStatus cancelled);

    @Query("""
            select sum(i.discountAmount) from Invoice i
            where i.branchId = :branchId
              and i.status <> :cancelled
              and i.issuedAt >= :from and i.issuedAt < :to
            """)
    BigDecimal sumDiscountByBranchAndPeriod(@Param("branchId") Long branchId,
                                            @Param("from") Instant from,
                                            @Param("to") Instant to,
                                            @Param("cancelled") InvoiceStatus cancelled);

    @Query("""
            select sum(i.taxAmount) from Invoice i
            where i.branchId = :branchId
              and i.status <> :cancelled
              and i.issuedAt >= :from and i.issuedAt < :to
            """)
    BigDecimal sumTaxByBranchAndPeriod(@Param("branchId") Long branchId,
                                       @Param("from") Instant from,
                                       @Param("to") Instant to,
                                       @Param("cancelled") InvoiceStatus cancelled);

    @Query("""
            select count(i) from Invoice i
            where i.branchId = :branchId
              and i.status <> :cancelled
              and i.issuedAt >= :from and i.issuedAt < :to
            """)
    long countByBranchAndPeriod(@Param("branchId") Long branchId,
                                @Param("from") Instant from,
                                @Param("to") Instant to,
                                @Param("cancelled") InvoiceStatus cancelled);

    @Query("""
            select sum(i.balanceDue) from Invoice i
            where i.branchId = :branchId
              and i.balanceDue > 0
              and i.status <> :cancelled
            """)
    BigDecimal sumOutstandingByBranch(@Param("branchId") Long branchId,
                                      @Param("cancelled") InvoiceStatus cancelled);

    @Query("""
            select count(i) from Invoice i
            where i.branchId = :branchId
              and i.balanceDue > 0
              and i.status <> :cancelled
            """)
    long countOutstandingByBranch(@Param("branchId") Long branchId,
                                  @Param("cancelled") InvoiceStatus cancelled);

    @Query("""
            select i.branchId, count(i), sum(i.totalAmount), sum(i.discountAmount), sum(i.taxAmount)
            from Invoice i
            where i.organizationId = :organizationId
              and i.status <> :cancelled
              and i.issuedAt >= :from and i.issuedAt < :to
            group by i.branchId
            """)
    List<Object[]> summarizeByBranch(@Param("organizationId") Long organizationId,
                                     @Param("from") Instant from,
                                     @Param("to") Instant to,
                                     @Param("cancelled") InvoiceStatus cancelled);

    @Query("""
            select i.branchId, count(i), sum(i.balanceDue)
            from Invoice i
            where i.organizationId = :organizationId
              and i.balanceDue > 0
              and i.status <> :cancelled
            group by i.branchId
            """)
    List<Object[]> outstandingByBranch(@Param("organizationId") Long organizationId,
                                       @Param("cancelled") InvoiceStatus cancelled);
}
