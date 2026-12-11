package com.medicalerp.laboratory.repository;

import com.medicalerp.laboratory.entity.LabResultAttachment;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface LabResultAttachmentRepository extends JpaRepository<LabResultAttachment, Long> {

    List<LabResultAttachment> findByLabRequestIdOrderByUploadedAtDesc(Long labRequestId);
}
