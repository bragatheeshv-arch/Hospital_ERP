package com.medicalerp.pharmacy.repository;

import com.medicalerp.pharmacy.entity.DispensingItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface DispensingItemRepository extends JpaRepository<DispensingItem, Long> {

    List<DispensingItem> findByDispensingIdOrderByIdAsc(Long dispensingId);

    @Query("select i from DispensingItem i join fetch i.medicine join fetch i.batch " +
            "where i.dispensing.id in :dispensingIds order by i.id asc")
    List<DispensingItem> findByDispensingIdIn(@Param("dispensingIds") Collection<Long> dispensingIds);
}
