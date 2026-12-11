package com.medicalerp.pharmacy.entity;

import com.medicalerp.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

import java.math.BigDecimal;

/** One medicine line on a dispensing. Prices are captured at dispense time. */
@Entity
@Table(name = "dispensing_items")
public class DispensingItem extends BaseEntity {

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "dispensing_id", nullable = false)
    private Dispensing dispensing;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "dispensingId".
    @Column(name = "dispensing_id", insertable = false, updatable = false)
    private Long dispensingId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "medicine_id", nullable = false)
    private Medicine medicine;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "medicineId".
    @Column(name = "medicine_id", insertable = false, updatable = false)
    private Long medicineId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "batch_id", nullable = false)
    private MedicineBatch batch;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "batchId".
    @Column(name = "batch_id", insertable = false, updatable = false)
    private Long batchId;

    @Column(name = "quantity", nullable = false)
    private int quantity;

    @Column(name = "unit_price", nullable = false, precision = 12, scale = 2)
    private BigDecimal unitPrice;

    @Column(name = "line_total", nullable = false, precision = 12, scale = 2)
    private BigDecimal lineTotal;

    public Dispensing getDispensing() { return dispensing; }
    public void setDispensing(Dispensing dispensing) { this.dispensing = dispensing; }
    public Medicine getMedicine() { return medicine; }
    public void setMedicine(Medicine medicine) { this.medicine = medicine; }
    public MedicineBatch getBatch() { return batch; }
    public void setBatch(MedicineBatch batch) { this.batch = batch; }
    public int getQuantity() { return quantity; }
    public void setQuantity(int quantity) { this.quantity = quantity; }
    public BigDecimal getUnitPrice() { return unitPrice; }
    public void setUnitPrice(BigDecimal unitPrice) { this.unitPrice = unitPrice; }
    public BigDecimal getLineTotal() { return lineTotal; }
    public void setLineTotal(BigDecimal lineTotal) { this.lineTotal = lineTotal; }
}
