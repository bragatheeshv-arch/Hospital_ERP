package com.medicalerp.notification.entity;

/**
 * Canonical notification kinds. Stored as VARCHAR(60) via EnumType.STRING, so
 * renaming a constant is a data migration — append new kinds instead.
 */
public enum NotificationType {
    APPOINTMENT_BOOKED,
    APPOINTMENT_CANCELLED,
    APPOINTMENT_RESCHEDULED,
    LAB_REQUEST_CREATED,
    LAB_RESULT_RELEASED,
    PRESCRIPTION_CREATED,
    LOW_STOCK,
    EXPIRY_WARNING,
    PURCHASE_REQUEST,
    STOCK_TRANSFER_REQUEST,
    PAYMENT_RECORDED,
    PENDING_APPROVAL,
    SYSTEM
}
