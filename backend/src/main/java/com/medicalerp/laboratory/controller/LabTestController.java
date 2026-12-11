package com.medicalerp.laboratory.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.laboratory.dto.LabDtos;
import com.medicalerp.laboratory.service.LabTestCatalogService;
import com.medicalerp.role.entity.Permissions;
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

@RestController
@RequestMapping("/api/v1/lab/tests")
public class LabTestController {

    private final LabTestCatalogService labTestCatalogService;

    public LabTestController(LabTestCatalogService labTestCatalogService) {
        this.labTestCatalogService = labTestCatalogService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.LAB_READ + "')")
    public ApiResponse<PageResponse<LabDtos.LabTestDto>> list(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) Boolean active,
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(labTestCatalogService.list(branchId, category, active, search, page, size));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('" + Permissions.LAB_WRITE + "')")
    public ApiResponse<LabDtos.LabTestDto> create(@Valid @RequestBody LabDtos.LabTestRequest request) {
        return ApiResponse.ok(labTestCatalogService.create(request));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_WRITE + "')")
    public ApiResponse<LabDtos.LabTestDto> update(@PathVariable Long id,
                                                  @Valid @RequestBody LabDtos.LabTestRequest request) {
        return ApiResponse.ok(labTestCatalogService.update(id, request));
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasAuthority('" + Permissions.LAB_WRITE + "')")
    public ApiResponse<LabDtos.LabTestDto> updateStatus(
            @PathVariable Long id,
            @Valid @RequestBody LabDtos.LabTestStatusRequest request) {
        return ApiResponse.ok(labTestCatalogService.updateStatus(id, request.active()));
    }
}
