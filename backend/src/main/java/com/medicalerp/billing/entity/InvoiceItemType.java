package com.medicalerp.billing.entity;

/** Source module of a billable line. reference_id points at that module's row. */
public enum InvoiceItemType {
    CONSULTATION,
    LABORATORY,
    PHARMACY,
    PROCEDURE,
    OTHER
}
