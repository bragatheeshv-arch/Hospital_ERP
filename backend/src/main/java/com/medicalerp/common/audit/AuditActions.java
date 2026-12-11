package com.medicalerp.common.audit;

/** Canonical audit action names. Add new constants rather than free-text strings. */
public final class AuditActions {
    private AuditActions() {}

    public static final String LOGIN_SUCCESS = "LOGIN_SUCCESS";
    public static final String LOGIN_FAILED = "LOGIN_FAILED";
    public static final String LOGOUT = "LOGOUT";
    public static final String TOKEN_REFRESH = "TOKEN_REFRESH";
    public static final String PASSWORD_CHANGED = "PASSWORD_CHANGED";
    public static final String USER_CREATED = "USER_CREATED";
    public static final String USER_UPDATED = "USER_UPDATED";
    public static final String USER_DISABLED = "USER_DISABLED";
    public static final String ROLE_CHANGED = "ROLE_CHANGED";
    public static final String BRANCH_CREATED = "BRANCH_CREATED";
    public static final String BRANCH_UPDATED = "BRANCH_UPDATED";
    public static final String BRANCH_STATUS_CHANGED = "BRANCH_STATUS_CHANGED";
    public static final String DEPARTMENT_CREATED = "DEPARTMENT_CREATED";
    public static final String DEPARTMENT_UPDATED = "DEPARTMENT_UPDATED";
    public static final String PATIENT_CREATED = "PATIENT_CREATED";
    public static final String PATIENT_UPDATED = "PATIENT_UPDATED";
    public static final String PATIENT_VIEWED = "PATIENT_VIEWED";
    public static final String APPOINTMENT_CREATED = "APPOINTMENT_CREATED";
    public static final String APPOINTMENT_RESCHEDULED = "APPOINTMENT_RESCHEDULED";
    public static final String APPOINTMENT_STATUS_CHANGED = "APPOINTMENT_STATUS_CHANGED";
    public static final String CONSULTATION_CREATED = "CONSULTATION_CREATED";
    public static final String CONSULTATION_FINALIZED = "CONSULTATION_FINALIZED";
    public static final String CONSULTATION_AMENDED = "CONSULTATION_AMENDED";
    public static final String PRESCRIPTION_CREATED = "PRESCRIPTION_CREATED";
    public static final String LAB_REQUEST_CREATED = "LAB_REQUEST_CREATED";
    public static final String LAB_RESULT_ENTERED = "LAB_RESULT_ENTERED";
    public static final String LAB_RESULT_VERIFIED = "LAB_RESULT_VERIFIED";
    public static final String LAB_REPORT_RELEASED = "LAB_REPORT_RELEASED";
    public static final String DISPENSING_RECORDED = "DISPENSING_RECORDED";
    public static final String INVENTORY_ADJUSTED = "INVENTORY_ADJUSTED";
    public static final String STOCK_TRANSFER_CREATED = "STOCK_TRANSFER_CREATED";
    public static final String STOCK_TRANSFER_STATUS_CHANGED = "STOCK_TRANSFER_STATUS_CHANGED";
    public static final String PURCHASE_ORDER_CREATED = "PURCHASE_ORDER_CREATED";
    public static final String PURCHASE_ORDER_RECEIVED = "PURCHASE_ORDER_RECEIVED";
    public static final String INVOICE_CREATED = "INVOICE_CREATED";
    public static final String PAYMENT_RECORDED = "PAYMENT_RECORDED";
    public static final String REFUND_RECORDED = "REFUND_RECORDED";
    public static final String INVOICE_CANCELLED = "INVOICE_CANCELLED";
    public static final String EMPLOYEE_CREATED = "EMPLOYEE_CREATED";
    public static final String EMPLOYEE_UPDATED = "EMPLOYEE_UPDATED";
    public static final String LEAVE_REQUESTED = "LEAVE_REQUESTED";
    public static final String LEAVE_DECIDED = "LEAVE_DECIDED";
    public static final String ATTENDANCE_RECORDED = "ATTENDANCE_RECORDED";
    public static final String DOCUMENT_UPLOADED = "DOCUMENT_UPLOADED";
    public static final String DOCUMENT_DOWNLOADED = "DOCUMENT_DOWNLOADED";
    public static final String DOCUMENT_DELETED = "DOCUMENT_DELETED";
    public static final String SETTING_UPDATED = "SETTING_UPDATED";
}
