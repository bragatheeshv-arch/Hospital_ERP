package com.medicalerp.document.repository;

import com.medicalerp.document.entity.Document;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.Optional;

public interface DocumentRepository extends JpaRepository<Document, Long>, JpaSpecificationExecutor<Document> {

    /** Soft-deleted rows are invisible to every read path. */
    Optional<Document> findByIdAndDeletedAtIsNull(Long id);
}
