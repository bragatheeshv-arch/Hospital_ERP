package com.medicalerp.billing.entity;

/** Lifecycle of an invoice. Only payment, refund and cancellation move it. */
public enum InvoiceStatus {
    UNPAID,
    PARTIALLY_PAID,
    PAID,
    REFUNDED,
    CANCELLED
}
