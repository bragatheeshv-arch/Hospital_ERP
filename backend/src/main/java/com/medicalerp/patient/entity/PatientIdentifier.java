package com.medicalerp.patient.entity;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

/**
 * Alternate identifier attached to a patient (national id, insurance number,
 * legacy MRN). Unique per branch so two branches can use the same external
 * numbering scheme without colliding.
 */
@Entity
@Table(name = "patient_identifiers", uniqueConstraints =
        @UniqueConstraint(name = "uk_patient_identifiers_branch_type_value",
                columnNames = {"branch_id", "identifier_type", "identifier_value"}))
public class PatientIdentifier extends BaseEntity {

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "patient_id", nullable = false)
    private Patient patient;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "patientId".
    @Column(name = "patient_id", insertable = false, updatable = false)
    private Long patientId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "branch_id", nullable = false)
    private Branch branch;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "branchId".
    @Column(name = "branch_id", insertable = false, updatable = false)
    private Long branchId;

    @Column(name = "identifier_type", nullable = false, length = 40)
    private String identifierType;

    @Column(name = "identifier_value", nullable = false, length = 80)
    private String identifierValue;

    public Patient getPatient() { return patient; }
    public void setPatient(Patient patient) { this.patient = patient; }
    public Branch getBranch() { return branch; }
    public void setBranch(Branch branch) { this.branch = branch; }
    public String getIdentifierType() { return identifierType; }
    public void setIdentifierType(String identifierType) { this.identifierType = identifierType; }
    public String getIdentifierValue() { return identifierValue; }
    public void setIdentifierValue(String identifierValue) { this.identifierValue = identifierValue; }
}
