package com.medicalerp.laboratory.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.laboratory.dto.LabDtos;
import com.medicalerp.laboratory.entity.LabStatus;
import com.medicalerp.laboratory.service.LabRequestService;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/v1/lab")
public class LabRequestController {

    private final LabRequestService labRequestService;

    public LabRequestController(LabRequestService labRequestService) {
        this.labRequestService = labRequestService;
    }

    @PostMapping("/requests")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_WRITE + "')")
    public ApiResponse<LabDtos.LabRequestDto> create(
            @Valid @RequestBody LabDtos.LabRequestCreateRequest request) {
        return ApiResponse.ok(labRequestService.create(request));
    }

    @GetMapping("/requests")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_READ + "')")
    public ApiResponse<PageResponse<LabDtos.LabRequestSummaryDto>> list(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) LabStatus status,
            @RequestParam(required = false) Long patientId,
            @RequestParam(required = false) Long doctorId,
            @RequestParam(required = false) Long technicianId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(labRequestService.list(branchId, status, patientId, doctorId,
                technicianId, from, to, page, size));
    }

    @GetMapping("/requests/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_READ + "')")
    public ApiResponse<LabDtos.LabRequestDto> get(@PathVariable Long id) {
        return ApiResponse.ok(labRequestService.get(id));
    }

    @PostMapping("/requests/{id}/collect-sample")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_WRITE + "')")
    public ApiResponse<LabDtos.LabRequestDto> collectSample(@PathVariable Long id) {
        return ApiResponse.ok(labRequestService.collectSample(id));
    }

    @PostMapping("/requests/{id}/assign")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_WRITE + "')")
    public ApiResponse<LabDtos.LabRequestDto> assign(
            @PathVariable Long id,
            @Valid @RequestBody LabDtos.AssignTechnicianRequest request) {
        return ApiResponse.ok(labRequestService.assign(id, request));
    }

    @PutMapping("/requests/{id}/results")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_WRITE + "')")
    public ApiResponse<LabDtos.LabRequestDto> enterResults(
            @PathVariable Long id,
            @Valid @RequestBody LabDtos.LabResultsRequest request) {
        return ApiResponse.ok(labRequestService.enterResults(id, request));
    }

    @PostMapping("/requests/{id}/complete")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_WRITE + "')")
    public ApiResponse<LabDtos.LabRequestDto> complete(@PathVariable Long id) {
        return ApiResponse.ok(labRequestService.complete(id));
    }

    @PostMapping("/requests/{id}/verify")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_VERIFY + "')")
    public ApiResponse<LabDtos.LabRequestDto> verify(@PathVariable Long id) {
        return ApiResponse.ok(labRequestService.verify(id));
    }

    @PostMapping("/requests/{id}/release")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_RELEASE + "')")
    public ApiResponse<LabDtos.LabRequestDto> release(@PathVariable Long id) {
        return ApiResponse.ok(labRequestService.release(id));
    }

    @PostMapping("/requests/{id}/cancel")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_WRITE + "')")
    public ApiResponse<LabDtos.LabRequestDto> cancel(
            @PathVariable Long id,
            @Valid @RequestBody LabDtos.CancelLabRequestRequest request) {
        return ApiResponse.ok(labRequestService.cancel(id, request));
    }

    @GetMapping("/patients/{patientId}/history")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_READ + "')")
    public ApiResponse<List<LabDtos.LabRequestSummaryDto>> patientHistory(@PathVariable Long patientId) {
        return ApiResponse.ok(labRequestService.patientHistory(patientId));
    }
}
