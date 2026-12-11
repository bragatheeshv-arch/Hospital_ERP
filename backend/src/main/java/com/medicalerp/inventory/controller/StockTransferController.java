package com.medicalerp.inventory.controller;

import com.medicalerp.inventory.dto.InventoryDtos.TransferDto;
import com.medicalerp.inventory.dto.InventoryDtos.TransferRejectRequest;
import com.medicalerp.inventory.dto.InventoryDtos.TransferRequest;
import com.medicalerp.inventory.entity.TransferStatus;
import com.medicalerp.inventory.service.StockTransferService;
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

/** Inter-branch stock transfers: request, approve/reject, dispatch, receive. */
@RestController
@RequestMapping("/api/v1/inventory/transfers")
public class StockTransferController {

    private final StockTransferService stockTransferService;

    public StockTransferController(StockTransferService stockTransferService) {
        this.stockTransferService = stockTransferService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('INVENTORY_READ')")
    public ApiResponse<PageResponse<TransferDto>> list(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) TransferStatus status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(stockTransferService.list(branchId, status, page, size));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('INVENTORY_READ')")
    public ApiResponse<TransferDto> get(@PathVariable Long id) {
        return ApiResponse.ok(stockTransferService.get(id));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('INVENTORY_WRITE')")
    public ApiResponse<TransferDto> create(@Valid @RequestBody TransferRequest request) {
        return ApiResponse.ok(stockTransferService.create(request));
    }

    @PostMapping("/{id}/approve")
    @PreAuthorize("hasAuthority('INVENTORY_APPROVE')")
    public ApiResponse<TransferDto> approve(@PathVariable Long id) {
        return ApiResponse.ok(stockTransferService.approve(id));
    }

    @PostMapping("/{id}/dispatch")
    @PreAuthorize("hasAuthority('INVENTORY_WRITE')")
    public ApiResponse<TransferDto> dispatch(@PathVariable Long id) {
        return ApiResponse.ok(stockTransferService.dispatch(id));
    }

    @PostMapping("/{id}/receive")
    @PreAuthorize("hasAuthority('INVENTORY_WRITE')")
    public ApiResponse<TransferDto> receive(@PathVariable Long id) {
        return ApiResponse.ok(stockTransferService.receive(id));
    }

    @PostMapping("/{id}/reject")
    @PreAuthorize("hasAuthority('INVENTORY_APPROVE')")
    public ApiResponse<TransferDto> reject(@PathVariable Long id,
                                            @Valid @RequestBody(required = false) TransferRejectRequest request) {
        return ApiResponse.ok(stockTransferService.reject(id, request));
    }
}
