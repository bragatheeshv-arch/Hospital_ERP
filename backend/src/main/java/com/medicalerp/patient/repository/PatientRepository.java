package com.medicalerp.patient.repository;

import com.medicalerp.patient.entity.Patient;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.Optional;

public interface PatientRepository extends JpaRepository<Patient, Long>, JpaSpecificationExecutor<Patient> {

    Optional<Patient> findByOrganizationIdAndPatientNumber(Long organizationId, String patientNumber);

    boolean existsByOrganizationIdAndPatientNumber(Long organizationId, String patientNumber);

    Optional<Patient> findTopByBranchIdAndPatientNumberStartingWithOrderByPatientNumberDesc(
            Long branchId, String patientNumberPrefix);

    long countByBranchId(Long branchId);

    long countByOrganizationId(Long organizationId);
}
