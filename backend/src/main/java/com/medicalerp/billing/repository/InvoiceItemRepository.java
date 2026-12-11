package com.medicalerp.billing.repository;

import com.medicalerp.billing.entity.InvoiceItem;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface InvoiceItemRepository extends JpaRepository<InvoiceItem, Long> {

    List<InvoiceItem> findByInvoiceIdOrderByIdAsc(Long invoiceId);

    List<InvoiceItem> findByInvoiceIdInOrderByInvoiceIdAscIdAsc(Collection<Long> invoiceIds);
}
