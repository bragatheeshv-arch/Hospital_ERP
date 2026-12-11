package com.medicalerp.consultation.repository;

import com.medicalerp.consultation.entity.Prescription;
import com.medicalerp.consultation.entity.PrescriptionStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface PrescriptionRepository extends JpaRepository<Prescription, Long>,
        JpaSpecificationExecutor<Prescription> {

    @Query("select count(p) from Prescription p where p.branchId = :branchId and p.status = :status")
    long countByBranchAndStatus(@Param("branchId") Long branchId, @Param("status") PrescriptionStatus status);

    List<Prescription> findByConsultationIdOrderByIdDesc(Long consultationId);

    List<Prescription> findByBranchIdAndStatusInOrderByIssuedAtAsc(
            Long branchId, Collection<PrescriptionStatus> statuses);

    long countByConsultationId(Long consultationId);
}
