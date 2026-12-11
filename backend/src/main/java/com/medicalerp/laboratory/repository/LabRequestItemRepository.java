package com.medicalerp.laboratory.repository;

import com.medicalerp.laboratory.entity.LabRequestItem;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface LabRequestItemRepository extends JpaRepository<LabRequestItem, Long> {

    List<LabRequestItem> findByLabRequestIdOrderByIdAsc(Long labRequestId);

    long countByLabRequestId(Long labRequestId);

    long countByLabRequestIdAndResultValueIsNull(Long labRequestId);
}
