package com.medicalerp.appointment.controller;

import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentCreateRequest;
import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentResponse;
import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentStatusRequest;
import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentUpdateRequest;
import com.medicalerp.appointment.entity.AppointmentStatus;
import com.medicalerp.appointment.service.AppointmentService;
import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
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
@RequestMapping("/api/v1/appointments")
public class AppointmentController {

    private final AppointmentService appointmentService;

    public AppointmentController(AppointmentService appointmentService) {
        this.appointmentService = appointmentService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('APPOINTMENT_READ')")
    public ApiResponse<PageResponse<AppointmentResponse>> list(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) Long doctorId,
            @RequestParam(required = false) Long patientId,
            @RequestParam(required = false) LocalDate date,
            @RequestParam(required = false) AppointmentStatus status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(appointmentService.list(branchId, doctorId, patientId, date, status, page, size));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('APPOINTMENT_WRITE')")
    public ApiResponse<AppointmentResponse> create(@Valid @RequestBody AppointmentCreateRequest request) {
        return ApiResponse.ok(appointmentService.create(request));
    }

    @GetMapping("/today")
    @PreAuthorize("hasAuthority('APPOINTMENT_READ')")
    public ApiResponse<List<AppointmentResponse>> today(@RequestParam(required = false) Long branchId) {
        return ApiResponse.ok(appointmentService.today(branchId));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('APPOINTMENT_READ')")
    public ApiResponse<AppointmentResponse> get(@PathVariable Long id) {
        return ApiResponse.ok(appointmentService.get(id));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('APPOINTMENT_WRITE')")
    public ApiResponse<AppointmentResponse> update(@PathVariable Long id,
                                                   @Valid @RequestBody AppointmentUpdateRequest request) {
        return ApiResponse.ok(appointmentService.update(id, request));
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasAuthority('APPOINTMENT_WRITE')")
    public ApiResponse<AppointmentResponse> updateStatus(@PathVariable Long id,
                                                         @Valid @RequestBody AppointmentStatusRequest request) {
        return ApiResponse.ok(appointmentService.updateStatus(id, request));
    }
}
