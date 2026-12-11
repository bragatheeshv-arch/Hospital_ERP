package com.medicalerp.inventory.entity;

/** Inter-branch stock transfer lifecycle. */
public enum TransferStatus {
    REQUESTED,
    APPROVED,
    DISPATCHED,
    RECEIVED,
    REJECTED,
    CANCELLED
}
