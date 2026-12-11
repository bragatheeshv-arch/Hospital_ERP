package com.medicalerp.patient.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.patient.dto.PatientDtos.PatientCreateRequest;
import com.medicalerp.patient.dto.PatientDtos.PatientResponse;
import com.medicalerp.patient.dto.PatientDtos.PatientSummaryDto;
import com.medicalerp.patient.dto.PatientDtos.PatientTimelineDto;
import com.medicalerp.patient.dto.PatientDtos.PatientUpdateRequest;
import com.medicalerp.patient.service.PatientService;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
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
@RequestMapping("/api/v1/patients")
public class PatientController {

    private final PatientService patientService;

    public PatientController(PatientService patientService) {
        this.patientService = patientService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('PATIENT_READ')")
    public ApiResponse<PageResponse<PatientSummaryDto>> list(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) Boolean active,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(patientService.list(search, branchId, active, page, size));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('PATIENT_WRITE')")
    public ApiResponse<PatientResponse> create(@Valid @RequestBody PatientCreateRequest request) {
        return ApiResponse.ok(patientService.create(request));
    }

    @GetMapping("/lookup")
    @PreAuthorize("hasAuthority('PATIENT_READ_ORG_WIDE')")
    public ApiResponse<List<PatientSummaryDto>> lookup(
            @RequestParam String query,
            @RequestParam(defaultValue = "20") int limit) {
        return ApiResponse.ok(patientService.lookup(query, limit));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('PATIENT_READ')")
    public ApiResponse<PatientResponse> get(@PathVariable Long id) {
        return ApiResponse.ok(patientService.get(id));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('PATIENT_WRITE')")
    public ApiResponse<PatientResponse> update(@PathVariable Long id,
                                               @Valid @RequestBody PatientUpdateRequest request) {
        return ApiResponse.ok(patientService.update(id, request));
    }

    @GetMapping("/{id}/timeline")
    @PreAuthorize("hasAuthority('PATIENT_READ')")
    public ApiResponse<PatientTimelineDto> timeline(@PathVariable Long id) {
        return ApiResponse.ok(patientService.timeline(id));
    }
}
