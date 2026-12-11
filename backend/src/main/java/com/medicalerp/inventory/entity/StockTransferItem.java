package com.medicalerp.inventory.entity;

import com.medicalerp.common.persistence.BaseEntity;
import com.medicalerp.pharmacy.entity.Medicine;
import com.medicalerp.pharmacy.entity.MedicineBatch;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

/** One medicine line on a stock transfer; batch is pinned at dispatch. */
@Entity
@Table(name = "stock_transfer_items")
public class StockTransferItem extends BaseEntity {

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "stock_transfer_id", nullable = false)
    private StockTransfer stockTransfer;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "stockTransferId".
    @Column(name = "stock_transfer_id", insertable = false, updatable = false)
    private Long stockTransferId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "medicine_id", nullable = false)
    private Medicine medicine;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "medicineId".
    @Column(name = "medicine_id", insertable = false, updatable = false)
    private Long medicineId;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "batch_id")
    private MedicineBatch batch;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "batchId".
    @Column(name = "batch_id", insertable = false, updatable = false)
    private Long batchId;

    @Column(name = "quantity", nullable = false)
    private int quantity;

    public StockTransfer getStockTransfer() { return stockTransfer; }
    public void setStockTransfer(StockTransfer stockTransfer) { this.stockTransfer = stockTransfer; }
    public Medicine getMedicine() { return medicine; }
    public void setMedicine(Medicine medicine) { this.medicine = medicine; }
    public MedicineBatch getBatch() { return batch; }
    public void setBatch(MedicineBatch batch) { this.batch = batch; }
    public int getQuantity() { return quantity; }
    public void setQuantity(int quantity) { this.quantity = quantity; }
}
