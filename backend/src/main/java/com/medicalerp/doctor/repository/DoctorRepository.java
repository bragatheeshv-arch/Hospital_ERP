package com.medicalerp.doctor.repository;

import com.medicalerp.doctor.entity.Doctor;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.List;
import java.util.Optional;

public interface DoctorRepository extends JpaRepository<Doctor, Long>, JpaSpecificationExecutor<Doctor> {

    List<Doctor> findByBranchIdOrderByFullNameAsc(Long branchId);

    Optional<Doctor> findByBranchIdAndUserId(Long branchId, Long userId);

    Optional<Doctor> findByBranchIdAndFullName(Long branchId, String fullName);

    Optional<Doctor> findByUserId(Long userId);

    long countByBranchId(Long branchId);
}
