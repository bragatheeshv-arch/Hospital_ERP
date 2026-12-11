package com.medicalerp.consultation.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.consultation.dto.PrescriptionDtos.CancelPrescriptionRequest;
import com.medicalerp.consultation.dto.PrescriptionDtos.PrescriptionDto;
import com.medicalerp.consultation.dto.PrescriptionDtos.UpdatePrescriptionRequest;
import com.medicalerp.consultation.entity.PrescriptionStatus;
import com.medicalerp.consultation.service.PrescriptionService;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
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
@RequestMapping("/api/v1/prescriptions")
@Validated
public class PrescriptionController {

    private final PrescriptionService prescriptionService;

    public PrescriptionController(PrescriptionService prescriptionService) {
        this.prescriptionService = prescriptionService;
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('" + Permissions.CONSULTATION_READ + "', '" + Permissions.PHARMACY_READ + "')")
    public ApiResponse<PageResponse<PrescriptionDto>> list(
            @RequestParam(required = false) @Positive Long branchId,
            @RequestParam(required = false) @Positive Long patientId,
            @RequestParam(required = false) PrescriptionStatus status,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(200) int size) {
        return ApiResponse.ok(prescriptionService.list(branchId, patientId, status, page, size));
    }

    /** Declared before /{id} so the literal path wins regardless of mapping order. */
    @GetMapping("/pending-dispense")
    @PreAuthorize("hasAuthority('" + Permissions.PHARMACY_READ + "')")
    public ApiResponse<List<PrescriptionDto>> pendingDispense(
            @RequestParam @NotNull @Positive Long branchId) {
        return ApiResponse.ok(prescriptionService.pendingDispense(branchId));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyAuthority('" + Permissions.CONSULTATION_READ + "', '" + Permissions.PHARMACY_READ + "')")
    public ApiResponse<PrescriptionDto> get(@PathVariable Long id) {
        return ApiResponse.ok(prescriptionService.get(id));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.CONSULTATION_WRITE + "')")
    public ApiResponse<PrescriptionDto> update(@PathVariable Long id,
                                               @Valid @RequestBody UpdatePrescriptionRequest request) {
        return ApiResponse.ok(prescriptionService.update(id, request));
    }

    @PostMapping("/{id}/issue")
    @PreAuthorize("hasAuthority('" + Permissions.CONSULTATION_WRITE + "')")
    public ApiResponse<PrescriptionDto> issue(@PathVariable Long id) {
        return ApiResponse.ok(prescriptionService.issue(id));
    }

    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAuthority('" + Permissions.CONSULTATION_WRITE + "')")
    public ApiResponse<PrescriptionDto> cancel(@PathVariable Long id,
                                               @Valid @RequestBody CancelPrescriptionRequest request) {
        return ApiResponse.ok(prescriptionService.cancel(id, request));
    }
}
