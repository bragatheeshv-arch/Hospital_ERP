package com.medicalerp.laboratory.repository;

import com.medicalerp.laboratory.entity.LabTest;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.List;
import java.util.Optional;

public interface LabTestRepository extends JpaRepository<LabTest, Long>, JpaSpecificationExecutor<LabTest> {

    Optional<LabTest> findByOrganizationIdAndCodeIgnoreCase(Long organizationId, String code);

    List<LabTest> findByOrganizationIdAndActiveTrueOrderByNameAsc(Long organizationId);
}
