package com.medicalerp.consultation.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.consultation.dto.ConsultationDtos.AmendConsultationRequest;
import com.medicalerp.consultation.dto.ConsultationDtos.AmendConsultationResponse;
import com.medicalerp.consultation.dto.ConsultationDtos.ConsultationDto;
import com.medicalerp.consultation.dto.ConsultationDtos.CreateConsultationRequest;
import com.medicalerp.consultation.dto.ConsultationDtos.UpdateConsultationRequest;
import com.medicalerp.consultation.dto.PrescriptionDtos.CreatePrescriptionRequest;
import com.medicalerp.consultation.dto.PrescriptionDtos.PrescriptionDto;
import com.medicalerp.consultation.entity.ConsultationStatus;
import com.medicalerp.consultation.service.ConsultationService;
import com.medicalerp.consultation.service.PrescriptionService;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import org.springframework.format.annotation.DateTimeFormat;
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

import java.time.LocalDate;

@RestController
@RequestMapping("/api/v1/consultations")
@Validated
public class ConsultationController {

    private final ConsultationService consultationService;
    private final PrescriptionService prescriptionService;

    public ConsultationController(ConsultationService consultationService,
                                  PrescriptionService prescriptionService) {
        this.consultationService = consultationService;
        this.prescriptionService = prescriptionService;
    }

    @PostMapping
    @PreAuthorize("hasAuthority('" + Permissions.CONSULTATION_WRITE + "')")
    public ApiResponse<ConsultationDto> create(@Valid @RequestBody CreateConsultationRequest request) {
        return ApiResponse.ok(consultationService.create(request));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.CONSULTATION_READ + "')")
    public ApiResponse<ConsultationDto> get(@PathVariable Long id) {
        return ApiResponse.ok(consultationService.get(id));
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.CONSULTATION_READ + "')")
    public ApiResponse<PageResponse<ConsultationDto>> list(
            @RequestParam(required = false) @Positive Long branchId,
            @RequestParam(required = false) @Positive Long patientId,
            @RequestParam(required = false) @Positive Long doctorId,
            @RequestParam(required = false) ConsultationStatus status,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(200) int size) {
        return ApiResponse.ok(consultationService.list(branchId, patientId, doctorId, status, from, to, page, size));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.CONSULTATION_WRITE + "')")
    public ApiResponse<ConsultationDto> update(@PathVariable Long id,
                                               @Valid @RequestBody UpdateConsultationRequest request) {
        return ApiResponse.ok(consultationService.update(id, request));
    }

    @PostMapping("/{id}/finalize")
    @PreAuthorize("hasAuthority('" + Permissions.CONSULTATION_WRITE + "')")
    public ApiResponse<ConsultationDto> finalize(@PathVariable Long id) {
        return ApiResponse.ok(consultationService.finalize(id));
    }

    @PostMapping("/{id}/amend")
    @PreAuthorize("hasAuthority('" + Permissions.CONSULTATION_WRITE + "')")
    public ApiResponse<AmendConsultationResponse> amend(@PathVariable Long id,
                                                        @Valid @RequestBody AmendConsultationRequest request) {
        return ApiResponse.ok(consultationService.amend(id, request));
    }

    @PostMapping("/{id}/prescriptions")
    @PreAuthorize("hasAuthority('" + Permissions.CONSULTATION_WRITE + "')")
    public ApiResponse<PrescriptionDto> createPrescription(
            @PathVariable Long id,
            @Valid @RequestBody CreatePrescriptionRequest request) {
        return ApiResponse.ok(prescriptionService.createForConsultation(id, request));
    }
}
