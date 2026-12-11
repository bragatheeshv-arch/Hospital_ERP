package com.medicalerp.laboratory.entity;

import com.medicalerp.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.time.Instant;

/** One test within a request, carrying its own result and abnormal flag. */
@Entity
@Table(name = "lab_request_items", uniqueConstraints =
        @UniqueConstraint(name = "uk_lab_item_request_test",
                columnNames = {"lab_request_id", "lab_test_id"}))
public class LabRequestItem extends BaseEntity {

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "lab_request_id", nullable = false)
    private LabRequest labRequest;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "labRequestId".
    @Column(name = "lab_request_id", insertable = false, updatable = false)
    private Long labRequestId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "lab_test_id", nullable = false)
    private LabTest labTest;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "labTestId".
    @Column(name = "lab_test_id", insertable = false, updatable = false)
    private Long labTestId;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 40)
    private LabStatus status = LabStatus.REQUESTED;

    @Column(name = "result_value", length = 200)
    private String resultValue;

    @Column(name = "result_unit", length = 40)
    private String resultUnit;

    @Column(name = "reference_range", length = 120)
    private String referenceRange;

    @Column(name = "result_entered_by")
    private Long resultEnteredBy;

    @Column(name = "result_entered_at")
    private Instant resultEnteredAt;

    @Enumerated(EnumType.STRING)
    @Column(name = "flag", length = 20)
    private LabItemFlag flag;

    public LabRequest getLabRequest() { return labRequest; }
    public void setLabRequest(LabRequest labRequest) { this.labRequest = labRequest; }
    public LabTest getLabTest() { return labTest; }
    public void setLabTest(LabTest labTest) { this.labTest = labTest; }
    public LabStatus getStatus() { return status; }
    public void setStatus(LabStatus status) { this.status = status; }
    public String getResultValue() { return resultValue; }
    public void setResultValue(String resultValue) { this.resultValue = resultValue; }
    public String getResultUnit() { return resultUnit; }
    public void setResultUnit(String resultUnit) { this.resultUnit = resultUnit; }
    public String getReferenceRange() { return referenceRange; }
    public void setReferenceRange(String referenceRange) { this.referenceRange = referenceRange; }
    public Long getResultEnteredBy() { return resultEnteredBy; }
    public void setResultEnteredBy(Long resultEnteredBy) { this.resultEnteredBy = resultEnteredBy; }
    public Instant getResultEnteredAt() { return resultEnteredAt; }
    public void setResultEnteredAt(Instant resultEnteredAt) { this.resultEnteredAt = resultEnteredAt; }
    public LabItemFlag getFlag() { return flag; }
    public void setFlag(LabItemFlag flag) { this.flag = flag; }
}
