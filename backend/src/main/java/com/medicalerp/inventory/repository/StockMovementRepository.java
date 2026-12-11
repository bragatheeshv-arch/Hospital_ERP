package com.medicalerp.inventory.repository;

import com.medicalerp.inventory.entity.StockMovement;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.List;

public interface StockMovementRepository
        extends JpaRepository<StockMovement, Long>, JpaSpecificationExecutor<StockMovement> {

    List<StockMovement> findByReferenceTypeAndReferenceIdOrderByIdAsc(String referenceType, Long referenceId);
}
