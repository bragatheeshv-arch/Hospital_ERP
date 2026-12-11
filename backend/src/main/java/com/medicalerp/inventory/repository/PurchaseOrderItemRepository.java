package com.medicalerp.inventory.repository;

import com.medicalerp.inventory.entity.PurchaseOrderItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface PurchaseOrderItemRepository extends JpaRepository<PurchaseOrderItem, Long> {

    List<PurchaseOrderItem> findByPurchaseOrderIdOrderByIdAsc(Long purchaseOrderId);

    Optional<PurchaseOrderItem> findByIdAndPurchaseOrderId(Long id, Long purchaseOrderId);

    @Query("select i.purchaseOrder.id as purchaseOrderId, " +
            "coalesce(sum(i.unitCost * i.quantityOrdered), 0) as totalCost " +
            "from PurchaseOrderItem i where i.purchaseOrder.id in :purchaseOrderIds " +
            "group by i.purchaseOrder.id")
    List<PurchaseOrderCost> totalCostByOrder(@Param("purchaseOrderIds") Collection<Long> purchaseOrderIds);

    interface PurchaseOrderCost {
        Long getPurchaseOrderId();
        BigDecimal getTotalCost();
    }
}
