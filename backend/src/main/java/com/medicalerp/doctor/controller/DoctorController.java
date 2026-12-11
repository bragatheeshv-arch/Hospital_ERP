package com.medicalerp.doctor.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.doctor.dto.DoctorDtos.DoctorAvailabilityDto;
import com.medicalerp.doctor.dto.DoctorDtos.DoctorRequest;
import com.medicalerp.doctor.dto.DoctorDtos.DoctorResponse;
import com.medicalerp.doctor.dto.DoctorDtos.DoctorSummaryDto;
import com.medicalerp.doctor.service.DoctorService;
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

import java.time.LocalDate;

@RestController
@RequestMapping("/api/v1/doctors")
public class DoctorController {

    private final DoctorService doctorService;

    public DoctorController(DoctorService doctorService) {
        this.doctorService = doctorService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('DOCTOR_READ')")
    public ApiResponse<PageResponse<DoctorSummaryDto>> list(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) Long departmentId,
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(doctorService.list(branchId, departmentId, search, page, size));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('DOCTOR_WRITE')")
    public ApiResponse<DoctorResponse> create(@Valid @RequestBody DoctorRequest request) {
        return ApiResponse.ok(doctorService.create(request));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('DOCTOR_READ')")
    public ApiResponse<DoctorResponse> get(@PathVariable Long id) {
        return ApiResponse.ok(doctorService.get(id));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('DOCTOR_WRITE')")
    public ApiResponse<DoctorResponse> update(@PathVariable Long id,
                                              @Valid @RequestBody DoctorRequest request) {
        return ApiResponse.ok(doctorService.update(id, request));
    }

    @GetMapping("/{id}/availability")
    @PreAuthorize("hasAuthority('DOCTOR_READ')")
    public ApiResponse<DoctorAvailabilityDto> availability(@PathVariable Long id,
                                                           @RequestParam(required = false) LocalDate date) {
        return ApiResponse.ok(doctorService.availability(id, date));
    }
}
