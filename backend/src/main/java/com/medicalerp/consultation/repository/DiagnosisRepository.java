package com.medicalerp.consultation.repository;

import com.medicalerp.consultation.entity.Diagnosis;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.List;

public interface DiagnosisRepository extends JpaRepository<Diagnosis, Long> {

    List<Diagnosis> findByConsultationIdOrderByIdAsc(Long consultationId);

    List<Diagnosis> findByConsultationIdInOrderByIdAsc(Collection<Long> consultationIds);

    @Modifying
    @Transactional
    @org.springframework.data.jpa.repository.Query("delete from Diagnosis d where d.consultationId = :consultationId")
    int deleteByConsultationId(@org.springframework.data.repository.query.Param("consultationId") Long consultationId);
}
