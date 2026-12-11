package com.medicalerp.inventory.controller;

import com.medicalerp.inventory.dto.InventoryDtos.PurchaseOrderDto;
import com.medicalerp.inventory.dto.InventoryDtos.PurchaseOrderRequest;
import com.medicalerp.inventory.dto.InventoryDtos.ReceiveRequest;
import com.medicalerp.inventory.entity.PurchaseOrderStatus;
import com.medicalerp.inventory.service.PurchaseOrderService;
import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Purchase orders: draft creation, approval, and receiving into stock. */
@RestController
@RequestMapping("/api/v1/inventory/purchase-orders")
public class PurchaseOrderController {

    private final PurchaseOrderService purchaseOrderService;

    public PurchaseOrderController(PurchaseOrderService purchaseOrderService) {
        this.purchaseOrderService = purchaseOrderService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('INVENTORY_READ')")
    public ApiResponse<PageResponse<PurchaseOrderDto>> list(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) PurchaseOrderStatus status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(purchaseOrderService.list(branchId, status, page, size));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('INVENTORY_READ')")
    public ApiResponse<PurchaseOrderDto> get(@PathVariable Long id) {
        return ApiResponse.ok(purchaseOrderService.get(id));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('INVENTORY_WRITE')")
    public ApiResponse<PurchaseOrderDto> create(@Valid @RequestBody PurchaseOrderRequest request) {
        return ApiResponse.ok(purchaseOrderService.create(request));
    }

    @PostMapping("/{id}/approve")
    @PreAuthorize("hasAuthority('INVENTORY_APPROVE')")
    public ApiResponse<PurchaseOrderDto> approve(@PathVariable Long id) {
        return ApiResponse.ok(purchaseOrderService.approve(id));
    }

    @PostMapping("/{id}/receive")
    @PreAuthorize("hasAuthority('INVENTORY_WRITE')")
    public ApiResponse<PurchaseOrderDto> receive(@PathVariable Long id,
                                                  @Valid @RequestBody ReceiveRequest request) {
        return ApiResponse.ok(purchaseOrderService.receive(id, request));
    }
}
