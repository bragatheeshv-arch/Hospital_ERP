package com.medicalerp.pharmacy.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.pharmacy.dto.PharmacyDtos.MedicineBatchDto;
import com.medicalerp.pharmacy.dto.PharmacyDtos.MedicineBatchRequest;
import com.medicalerp.pharmacy.dto.PharmacyDtos.MedicineDto;
import com.medicalerp.pharmacy.dto.PharmacyDtos.MedicineRequest;
import com.medicalerp.pharmacy.service.MedicineService;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/pharmacy/medicines")
@Validated
public class MedicineController {

    private final MedicineService medicineService;

    public MedicineController(MedicineService medicineService) {
        this.medicineService = medicineService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.PHARMACY_READ + "')")
    public ApiResponse<PageResponse<MedicineDto>> list(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Boolean active,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(200) int size) {
        return ApiResponse.ok(medicineService.list(search, active, page, size));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.PHARMACY_READ + "')")
    public ApiResponse<MedicineDto> get(@PathVariable @Positive Long id) {
        return ApiResponse.ok(medicineService.get(id));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('" + Permissions.PHARMACY_WRITE + "')")
    public ApiResponse<MedicineDto> create(
            @Valid @RequestBody MedicineRequest request) {
        return ApiResponse.ok(medicineService.create(request));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.PHARMACY_WRITE + "')")
    public ApiResponse<MedicineDto> update(
            @PathVariable @Positive Long id,
            @Valid @RequestBody MedicineRequest request) {
        return ApiResponse.ok(medicineService.update(id, request));
    }

    /** Bare list (not paged); service falls back to the caller's default branch when branchId is omitted. */
    @GetMapping("/{id}/batches")
    @PreAuthorize("hasAuthority('" + Permissions.PHARMACY_READ + "')")
    public ApiResponse<List<MedicineBatchDto>> listBatches(
            @PathVariable @Positive Long id,
            @RequestParam(required = false) @Positive Long branchId) {
        return ApiResponse.ok(medicineService.listBatches(id, branchId));
    }

    @PostMapping("/{id}/batches")
    @PreAuthorize("hasAuthority('" + Permissions.PHARMACY_WRITE + "')")
    public ApiResponse<MedicineBatchDto> createBatch(
            @PathVariable @Positive Long id,
            @Valid @RequestBody MedicineBatchRequest request) {
        return ApiResponse.ok(medicineService.addBatch(id, request));
    }
}
