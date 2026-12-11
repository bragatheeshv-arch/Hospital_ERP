package com.medicalerp.inventory.repository;

import com.medicalerp.inventory.entity.StockTransferItem;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface StockTransferItemRepository extends JpaRepository<StockTransferItem, Long> {

    List<StockTransferItem> findByStockTransferIdOrderByIdAsc(Long stockTransferId);
}
