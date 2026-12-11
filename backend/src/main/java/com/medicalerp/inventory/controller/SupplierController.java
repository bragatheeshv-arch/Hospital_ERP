package com.medicalerp.inventory.controller;

import com.medicalerp.inventory.dto.InventoryDtos.SupplierDto;
import com.medicalerp.inventory.dto.InventoryDtos.SupplierRequest;
import com.medicalerp.inventory.service.SupplierService;
import com.medicalerp.common.response.ApiResponse;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** Supplier master data — organization-scoped, bare list (no pagination). */
@RestController
@RequestMapping("/api/v1/inventory/suppliers")
public class SupplierController {

    private final SupplierService supplierService;

    public SupplierController(SupplierService supplierService) {
        this.supplierService = supplierService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('INVENTORY_READ')")
    public ApiResponse<List<SupplierDto>> list() {
        return ApiResponse.ok(supplierService.list());
    }

    @PostMapping
    @PreAuthorize("hasAuthority('INVENTORY_WRITE')")
    public ApiResponse<SupplierDto> create(@Valid @RequestBody SupplierRequest request) {
        return ApiResponse.ok(supplierService.create(request));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('INVENTORY_WRITE')")
    public ApiResponse<SupplierDto> update(@PathVariable Long id,
                                           @Valid @RequestBody SupplierRequest request) {
        return ApiResponse.ok(supplierService.update(id, request));
    }
}
