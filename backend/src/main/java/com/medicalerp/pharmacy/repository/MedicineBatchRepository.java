package com.medicalerp.pharmacy.repository;

import com.medicalerp.pharmacy.entity.MedicineBatch;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface MedicineBatchRepository
        extends JpaRepository<MedicineBatch, Long>, JpaSpecificationExecutor<MedicineBatch> {

    @Query("select b from MedicineBatch b join fetch b.medicine " +
            "where b.branch.id = :branchId and b.medicine.id = :medicineId " +
            "order by b.expiryDate asc, b.id asc")
    List<MedicineBatch> findByBranchAndMedicine(@Param("branchId") Long branchId,
                                                @Param("medicineId") Long medicineId);

    @Query("select b from MedicineBatch b join fetch b.medicine " +
            "where b.branch.id = :branchId and b.expiryDate <= :date and b.quantityOnHand > 0 " +
            "order by b.expiryDate asc, b.id asc")
    List<MedicineBatch> findExpiringBefore(@Param("branchId") Long branchId,
                                           @Param("date") LocalDate date);

    @Query("select coalesce(sum(b.quantityOnHand), 0) from MedicineBatch b " +
            "where b.branch.id = :branchId and b.medicine.id = :medicineId")
    Integer sumQuantity(@Param("branchId") Long branchId,
                        @Param("medicineId") Long medicineId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select b from MedicineBatch b where b.id = :id")
    Optional<MedicineBatch> findByIdForUpdate(@Param("id") Long id);

    Optional<MedicineBatch> findByBranch_IdAndMedicine_IdAndBatchNumber(
            Long branchId, Long medicineId, String batchNumber);

    @Query("select b.medicine.id as medicineId, " +
            "coalesce(sum(b.quantityOnHand), 0) as totalQuantity, " +
            "count(b) as batchCount, " +
            "min(b.expiryDate) as earliestExpiry " +
            "from MedicineBatch b " +
            "where b.branch.id = :branchId and b.medicine.id in :medicineIds " +
            "group by b.medicine.id")
    List<MedicineStockAggregate> aggregateStock(@Param("branchId") Long branchId,
                                                @Param("medicineIds") Collection<Long> medicineIds);

    /** Aggregate stock for one medicine across all batches at a branch. */
    interface MedicineStockAggregate {
        Long getMedicineId();
        Long getTotalQuantity();
        Long getBatchCount();
        LocalDate getEarliestExpiry();
    }
}
