package com.medicalerp.role.entity;

/** Canonical permission codes. Every @PreAuthorize expression uses these values. */
public final class Permissions {
    private Permissions() {}

    // Organization / branches / departments
    public static final String ORG_READ = "ORG_READ";
    public static final String ORG_WRITE = "ORG_WRITE";
    public static final String BRANCH_READ = "BRANCH_READ";
    public static final String BRANCH_WRITE = "BRANCH_WRITE";
    public static final String DEPARTMENT_READ = "DEPARTMENT_READ";
    public static final String DEPARTMENT_WRITE = "DEPARTMENT_WRITE";

    // Users and authorization
    public static final String USER_READ = "USER_READ";
    public static final String USER_WRITE = "USER_WRITE";
    public static final String ROLE_READ = "ROLE_READ";
    public static final String ROLE_WRITE = "ROLE_WRITE";

    // Patients
    public static final String PATIENT_READ = "PATIENT_READ";
    public static final String PATIENT_WRITE = "PATIENT_WRITE";
    public static final String PATIENT_READ_ORG_WIDE = "PATIENT_READ_ORG_WIDE";

    // Appointments and clinical
    public static final String APPOINTMENT_READ = "APPOINTMENT_READ";
    public static final String APPOINTMENT_WRITE = "APPOINTMENT_WRITE";
    public static final String DOCTOR_READ = "DOCTOR_READ";
    public static final String DOCTOR_WRITE = "DOCTOR_WRITE";
    public static final String CONSULTATION_READ = "CONSULTATION_READ";
    public static final String CONSULTATION_WRITE = "CONSULTATION_WRITE";

    // Laboratory
    public static final String LAB_READ = "LAB_READ";
    public static final String LAB_WRITE = "LAB_WRITE";
    public static final String LAB_VERIFY = "LAB_VERIFY";
    public static final String LAB_RELEASE = "LAB_RELEASE";

    // Pharmacy
    public static final String PHARMACY_READ = "PHARMACY_READ";
    public static final String PHARMACY_WRITE = "PHARMACY_WRITE";
    public static final String PHARMACY_DISPENSE = "PHARMACY_DISPENSE";

    // Inventory
    public static final String INVENTORY_READ = "INVENTORY_READ";
    public static final String INVENTORY_WRITE = "INVENTORY_WRITE";
    public static final String INVENTORY_APPROVE = "INVENTORY_APPROVE";

    // Billing / finance
    public static final String BILLING_READ = "BILLING_READ";
    public static final String BILLING_WRITE = "BILLING_WRITE";
    public static final String BILLING_DISCOUNT = "BILLING_DISCOUNT";
    public static final String BILLING_REFUND = "BILLING_REFUND";
    public static final String FINANCE_REPORT_READ = "FINANCE_REPORT_READ";

    // HR
    public static final String HR_READ = "HR_READ";
    public static final String HR_WRITE = "HR_WRITE";
    public static final String HR_APPROVE = "HR_APPROVE";
    public static final String SALARY_READ = "SALARY_READ";

    // Reports
    public static final String REPORT_BRANCH_READ = "REPORT_BRANCH_READ";
    public static final String REPORT_ORG_READ = "REPORT_ORG_READ";

    // Platform
    public static final String NOTIFICATION_READ = "NOTIFICATION_READ";
    public static final String AUDIT_READ = "AUDIT_READ";
    public static final String DOCUMENT_READ = "DOCUMENT_READ";
    public static final String DOCUMENT_WRITE = "DOCUMENT_WRITE";
    public static final String SETTINGS_READ = "SETTINGS_READ";
    public static final String SETTINGS_WRITE = "SETTINGS_WRITE";
}
