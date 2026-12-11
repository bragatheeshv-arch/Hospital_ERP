package com.medicalerp.laboratory.repository;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.laboratory.entity.LabRequest;
import com.medicalerp.laboratory.entity.LabStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface LabRequestRepository extends JpaRepository<LabRequest, Long>, JpaSpecificationExecutor<LabRequest> {

    long countByBranchIdAndStatus(Long branchId, LabStatus status);

    long countByBranchIdAndRequestNumberStartingWith(Long branchId, String prefix);

    boolean existsByOrganizationIdAndRequestNumber(Long organizationId, String requestNumber);

    /**
     * Locks the branch row so request-number allocation for that branch is
     * serialized for the duration of the creating transaction.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select b from Branch b where b.id = :branchId")
    Optional<Branch> lockBranch(@Param("branchId") Long branchId);

    @Query("""
            select r from LabRequest r
            where r.patientId = :patientId
              and r.status in :statuses
              and r.branch.id in :branchIds
            order by r.requestedAt desc, r.id desc
            """)
    List<LabRequest> findPatientHistory(@Param("patientId") Long patientId,
                                        @Param("statuses") Collection<LabStatus> statuses,
                                        @Param("branchIds") Collection<Long> branchIds);
}
