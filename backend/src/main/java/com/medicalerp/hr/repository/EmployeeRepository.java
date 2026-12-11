package com.medicalerp.hr.repository;

import com.medicalerp.hr.entity.Employee;
import com.medicalerp.hr.entity.EmploymentStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface EmployeeRepository extends JpaRepository<Employee, Long>, JpaSpecificationExecutor<Employee> {

    boolean existsByOrganizationIdAndEmployeeNumber(Long organizationId, String employeeNumber);

    Optional<Employee> findByOrganizationIdAndEmployeeNumber(Long organizationId, String employeeNumber);

    List<Employee> findByBranchIdOrderByEmployeeNumberAsc(Long branchId);

    long countByBranchIdAndActiveTrue(Long branchId);

    long countByBranchIdAndEmploymentStatusAndActiveTrue(Long branchId, EmploymentStatus employmentStatus);

    /** Lexicographic max is safe while sequence numbers are zero-padded to 4 digits. */
    @Query("""
            select max(e.employeeNumber) from Employee e
            where e.organization.id = :organizationId
              and e.employeeNumber like concat(:prefix, '%')
            """)
    String findMaxEmployeeNumber(@Param("organizationId") Long organizationId,
                                 @Param("prefix") String prefix);
}
