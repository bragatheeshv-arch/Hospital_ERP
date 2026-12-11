package com.medicalerp.pharmacy.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.pharmacy.dto.PharmacyDtos.DispenseRequest;
import com.medicalerp.pharmacy.dto.PharmacyDtos.DispensingDto;
import com.medicalerp.pharmacy.dto.PharmacyDtos.StockAlertsDto;
import com.medicalerp.pharmacy.service.DispensingService;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.security.SecurityUtils;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@RestController
@RequestMapping("/api/v1/pharmacy")
@Validated
public class DispensingController {

    private final DispensingService dispensingService;

    public DispensingController(DispensingService dispensingService) {
        this.dispensingService = dispensingService;
    }

    @PostMapping("/dispensings")
    @PreAuthorize("hasAuthority('" + Permissions.PHARMACY_DISPENSE + "')")
    public ApiResponse<DispensingDto> dispense(
            @Valid @RequestBody DispenseRequest request) {
        return ApiResponse.ok(dispensingService.dispense(request));
    }

    @GetMapping("/dispensings")
    @PreAuthorize("hasAuthority('" + Permissions.PHARMACY_READ + "')")
    public ApiResponse<PageResponse<DispensingDto>> list(
            @RequestParam(required = false) @Positive Long branchId,
            @RequestParam(required = false) @Positive Long patientId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(200) int size) {
        return ApiResponse.ok(dispensingService.list(
                resolveBranch(branchId), patientId, from, to, page, size));
    }

    @GetMapping("/stock-alerts")
    @PreAuthorize("hasAuthority('" + Permissions.PHARMACY_READ + "')")
    public ApiResponse<StockAlertsDto> stockAlerts(
            @RequestParam(required = false) @Positive Long branchId) {
        return ApiResponse.ok(dispensingService.stockAlerts(resolveBranch(branchId)));
    }

    /**
     * DispensingService asserts branch access directly (a null branchId is
     * denied there), so an omitted branchId resolves to the caller's default
     * branch here — the same fallback MedicineService.listBatches applies.
     */
    private Long resolveBranch(Long branchId) {
        return branchId == null ? SecurityUtils.requireDefaultBranch() : branchId;
    }
}
