package com.medicalerp.consultation.repository;

import com.medicalerp.consultation.entity.Consultation;
import com.medicalerp.consultation.entity.ConsultationStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.List;

public interface ConsultationRepository extends JpaRepository<Consultation, Long>,
        JpaSpecificationExecutor<Consultation> {

    List<Consultation> findByPatientIdOrderByCreatedAtDesc(Long patientId);

    List<Consultation> findByAppointmentIdOrderByCreatedAtDesc(Long appointmentId);

    long countByBranchIdAndStatus(Long branchId, ConsultationStatus status);
}
