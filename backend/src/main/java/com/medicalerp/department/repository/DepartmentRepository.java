package com.medicalerp.department.repository;

import com.medicalerp.department.entity.Department;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface DepartmentRepository extends JpaRepository<Department, Long> {
    List<Department> findByBranchIdOrderByNameAsc(Long branchId);
    Optional<Department> findByBranchIdAndCode(Long branchId, String code);
    boolean existsByBranchIdAndCode(Long branchId, String code);
    long countByBranchIdAndActiveTrue(Long branchId);
}
