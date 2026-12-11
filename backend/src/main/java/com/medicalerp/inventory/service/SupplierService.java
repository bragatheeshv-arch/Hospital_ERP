package com.medicalerp.inventory.service;

import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.inventory.dto.InventoryDtos.SupplierDto;
import com.medicalerp.inventory.dto.InventoryDtos.SupplierRequest;
import com.medicalerp.inventory.entity.Supplier;
import com.medicalerp.inventory.repository.SupplierRepository;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/** Supplier master data, organization-scoped. */
@Service
public class SupplierService {

    private final SupplierRepository supplierRepository;
    private final OrganizationRepository organizationRepository;
    private final AuditService auditService;

    public SupplierService(SupplierRepository supplierRepository,
                           OrganizationRepository organizationRepository,
                           AuditService auditService) {
        this.supplierRepository = supplierRepository;
        this.organizationRepository = organizationRepository;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public List<SupplierDto> list() {
        return supplierRepository.findByOrganizationIdOrderByNameAsc(SecurityUtils.currentOrgId()).stream()
                .map(SupplierDto::from)
                .toList();
    }

    @Transactional
    public SupplierDto create(SupplierRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        String name = request.name().trim();
        if (supplierRepository.existsByOrganizationIdAndNameIgnoreCase(organizationId, name)) {
            throw ApiException.conflict("A supplier named '" + name + "' already exists");
        }

        Supplier supplier = new Supplier();
        supplier.setOrganization(organizationRepository.getReferenceById(organizationId));
        apply(supplier, request);
        supplier = supplierRepository.save(supplier);

        audit("SUPPLIER_CREATED", supplier.getId(), "Created supplier " + supplier.getName());
        return SupplierDto.from(supplier);
    }

    @Transactional
    public SupplierDto update(Long id, SupplierRequest request) {
        Long organizationId = SecurityUtils.currentOrgId();
        Supplier supplier = supplierRepository.findByIdAndOrganizationId(id, organizationId)
                .orElseThrow(() -> ApiException.notFound("Supplier"));
        String name = request.name().trim();
        if (!supplier.getName().equalsIgnoreCase(name)
                && supplierRepository.existsByOrganizationIdAndNameIgnoreCase(organizationId, name)) {
            throw ApiException.conflict("A supplier named '" + name + "' already exists");
        }
        apply(supplier, request);
        supplier = supplierRepository.save(supplier);

        audit("SUPPLIER_UPDATED", supplier.getId(), "Updated supplier " + supplier.getName());
        return SupplierDto.from(supplier);
    }

    private void apply(Supplier supplier, SupplierRequest request) {
        supplier.setName(request.name().trim());
        supplier.setContactPerson(trimToNull(request.contactPerson()));
        supplier.setPhone(trimToNull(request.phone()));
        supplier.setEmail(trimToNull(request.email()));
        supplier.setAddress(trimToNull(request.address()));
        supplier.setActive(request.active() == null || request.active());
    }

    private String trimToNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private void audit(String action, Long entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                principal.getOrganizationId(), null, principal.getUserId(), principal.getEmail(),
                action, "Supplier", entityId == null ? null : entityId.toString(),
                details, CorrelationIdFilter.current(), null));
    }
}
