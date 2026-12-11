package com.medicalerp.pharmacy.repository;

import com.medicalerp.pharmacy.entity.Dispensing;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.Optional;

public interface DispensingRepository
        extends JpaRepository<Dispensing, Long>, JpaSpecificationExecutor<Dispensing> {

    boolean existsByPrescriptionId(Long prescriptionId);

    Optional<Dispensing> findByIdAndOrganizationId(Long id, Long organizationId);
}
