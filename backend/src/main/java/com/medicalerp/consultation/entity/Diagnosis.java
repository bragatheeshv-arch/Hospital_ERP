package com.medicalerp.consultation.entity;

import com.medicalerp.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

/**
 * A diagnosis line attached to a consultation. Never inferred by the system:
 * the clinician supplies code, description and primary flag explicitly.
 */
@Entity
@Table(name = "diagnoses")
public class Diagnosis extends BaseEntity {

    @Column(name = "organization_id", nullable = false)
    private Long organizationId;

    @Column(name = "branch_id", nullable = false)
    private Long branchId;

    @Column(name = "consultation_id", nullable = false)
    private Long consultationId;

    @Column(name = "code", length = 40)
    private String code;

    @Column(name = "description", nullable = false, length = 500)
    private String description;

    @Column(name = "primary_diagnosis", nullable = false)
    private boolean primaryDiagnosis;

    public Long getOrganizationId() { return organizationId; }
    public void setOrganizationId(Long organizationId) { this.organizationId = organizationId; }
    public Long getBranchId() { return branchId; }
    public void setBranchId(Long branchId) { this.branchId = branchId; }
    public Long getConsultationId() { return consultationId; }
    public void setConsultationId(Long consultationId) { this.consultationId = consultationId; }
    public String getCode() { return code; }
    public void setCode(String code) { this.code = code; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public boolean isPrimaryDiagnosis() { return primaryDiagnosis; }
    public void setPrimaryDiagnosis(boolean primaryDiagnosis) { this.primaryDiagnosis = primaryDiagnosis; }
}
