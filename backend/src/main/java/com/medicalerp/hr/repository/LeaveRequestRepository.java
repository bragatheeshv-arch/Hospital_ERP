package com.medicalerp.hr.repository;

import com.medicalerp.hr.entity.LeaveRequest;
import com.medicalerp.hr.entity.LeaveStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.time.LocalDate;

public interface LeaveRequestRepository extends JpaRepository<LeaveRequest, Long>, JpaSpecificationExecutor<LeaveRequest> {

    /**
     * Overlap predicate: ranges [startDate, endDate] intersect when
     * existing.startDate <= candidate.endDate AND existing.endDate >= candidate.startDate.
     */
    boolean existsByEmployeeIdAndStatusAndStartDateLessThanEqualAndEndDateGreaterThanEqual(
            Long employeeId, LeaveStatus status, LocalDate endDate, LocalDate startDate);

    boolean existsByEmployeeIdAndStatusAndStartDateLessThanEqualAndEndDateGreaterThanEqualAndIdNot(
            Long employeeId, LeaveStatus status, LocalDate endDate, LocalDate startDate, Long id);

    long countByBranchIdAndStatus(Long branchId, LeaveStatus status);
}
