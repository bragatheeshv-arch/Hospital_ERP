package com.medicalerp.inventory.controller;

import com.medicalerp.inventory.dto.InventoryDtos.AdjustmentRequest;
import com.medicalerp.inventory.dto.InventoryDtos.MovementDto;
import com.medicalerp.inventory.dto.InventoryDtos.StockItemDto;
import com.medicalerp.inventory.entity.MovementType;
import com.medicalerp.inventory.service.InventoryService;
import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

/** Branch stock levels, manual adjustments and the signed movement ledger. */
@RestController
@RequestMapping("/api/v1/inventory")
public class InventoryController {

    private final InventoryService inventoryService;

    public InventoryController(InventoryService inventoryService) {
        this.inventoryService = inventoryService;
    }

    @GetMapping("/stock")
    @PreAuthorize("hasAuthority('INVENTORY_READ')")
    public ApiResponse<PageResponse<StockItemDto>> listStock(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(inventoryService.listStock(branchId, search, page, size));
    }

    @PostMapping("/stock/adjust")
    @PreAuthorize("hasAuthority('INVENTORY_WRITE')")
    public ApiResponse<MovementDto> adjust(@Valid @RequestBody AdjustmentRequest request) {
        return ApiResponse.ok(inventoryService.adjust(request));
    }

    /**
     * Canonical query keys per `services/inventory.ts` (`StockMovementListParams`):
     * {@code branchId, medicineId, type, from, to}. The legacy page adapter
     * (`pages/inventory/api.ts`) additionally forwards {@code movementType},
     * {@code fromDate} and {@code toDate}; those are accepted as aliases when the
     * canonical key is absent so both live consumers resolve.
     */
    @GetMapping("/movements")
    @PreAuthorize("hasAuthority('INVENTORY_READ')")
    public ApiResponse<PageResponse<MovementDto>> listMovements(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) Long medicineId,
            @RequestParam(required = false) MovementType type,
            @RequestParam(required = false) MovementType movementType,
            @RequestParam(required = false) LocalDate from,
            @RequestParam(required = false) LocalDate fromDate,
            @RequestParam(required = false) LocalDate to,
            @RequestParam(required = false) LocalDate toDate,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        MovementType effectiveType = type != null ? type : movementType;
        LocalDate effectiveFrom = from != null ? from : fromDate;
        LocalDate effectiveTo = to != null ? to : toDate;
        return ApiResponse.ok(inventoryService.listMovements(
                branchId, medicineId, effectiveType, effectiveFrom, effectiveTo, page, size));
    }
}
