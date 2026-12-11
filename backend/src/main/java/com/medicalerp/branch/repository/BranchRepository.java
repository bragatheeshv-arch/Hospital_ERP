package com.medicalerp.branch.repository;

import com.medicalerp.branch.entity.Branch;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.List;
import java.util.Optional;

public interface BranchRepository extends JpaRepository<Branch, Long>, JpaSpecificationExecutor<Branch> {
    List<Branch> findByOrganizationIdOrderByNameAsc(Long organizationId);
    Optional<Branch> findByOrganizationIdAndCode(Long organizationId, String code);
    boolean existsByOrganizationIdAndCode(Long organizationId, String code);
    long countByOrganizationIdAndActiveTrue(Long organizationId);
}
