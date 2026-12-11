package com.medicalerp.patient.repository;

import com.medicalerp.patient.entity.PatientIdentifier;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface PatientIdentifierRepository extends JpaRepository<PatientIdentifier, Long> {

    List<PatientIdentifier> findByPatientIdOrderByIdAsc(Long patientId);

    boolean existsByBranchIdAndIdentifierTypeAndIdentifierValue(
            Long branchId, String identifierType, String identifierValue);

    void deleteByPatientId(Long patientId);
}
