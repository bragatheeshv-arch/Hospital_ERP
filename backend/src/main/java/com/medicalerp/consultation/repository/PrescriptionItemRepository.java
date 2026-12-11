package com.medicalerp.consultation.repository;

import com.medicalerp.consultation.entity.PrescriptionItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.List;

public interface PrescriptionItemRepository extends JpaRepository<PrescriptionItem, Long> {

    List<PrescriptionItem> findByPrescriptionIdOrderByIdAsc(Long prescriptionId);

    List<PrescriptionItem> findByPrescriptionIdInOrderByIdAsc(Collection<Long> prescriptionIds);

    @Modifying
    @Transactional
    @org.springframework.data.jpa.repository.Query("delete from PrescriptionItem i where i.prescriptionId = :prescriptionId")
    int deleteByPrescriptionId(@org.springframework.data.repository.query.Param("prescriptionId") Long prescriptionId);
}
