package com.medicalerp.inventory.entity;

/** Direction-bearing stock ledger entry kinds. Quantities are signed on the row. */
public enum MovementType {
    PURCHASE_RECEIPT,
    DISPENSING,
    ADJUSTMENT,
    TRANSFER_OUT,
    TRANSFER_IN,
    RETURN
}
