package com.medicalerp.consultation.entity;

/** Lifecycle of a prescription, from authoring to pharmacy dispensing. */
public enum PrescriptionStatus {
    DRAFT,
    ISSUED,
    DISPENSED,
    PARTIALLY_DISPENSED,
    CANCELLED
}
