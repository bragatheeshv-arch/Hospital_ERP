package com.medicalerp.consultation.entity;

/** Lifecycle of a clinical consultation. FINALIZED rows are immutable. */
public enum ConsultationStatus {
    DRAFT,
    FINALIZED,
    AMENDED
}
