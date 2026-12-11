package com.medicalerp.organization.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.organization.dto.OrganizationDtos.CreateOrganizationRequest;
import com.medicalerp.organization.dto.OrganizationDtos.OrganizationDto;
import com.medicalerp.organization.dto.OrganizationDtos.UpdateOrganizationRequest;
import com.medicalerp.organization.service.OrganizationService;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/organizations")
public class OrganizationController {

    private final OrganizationService organizationService;

    public OrganizationController(OrganizationService organizationService) {
        this.organizationService = organizationService;
    }

    @GetMapping("/current")
    @PreAuthorize("hasAuthority('" + Permissions.ORG_READ + "')")
    public ApiResponse<OrganizationDto> current() {
        return ApiResponse.ok(organizationService.current());
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.ORG_READ + "')")
    public ApiResponse<List<OrganizationDto>> list() {
        return ApiResponse.ok(organizationService.list());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.ORG_READ + "')")
    public ApiResponse<OrganizationDto> get(@PathVariable Long id) {
        return ApiResponse.ok(organizationService.get(id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('" + Permissions.ORG_WRITE + "')")
    public ApiResponse<OrganizationDto> create(@Valid @RequestBody CreateOrganizationRequest request) {
        return ApiResponse.ok(organizationService.create(request));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.ORG_WRITE + "')")
    public ApiResponse<OrganizationDto> update(@PathVariable Long id,
                                               @Valid @RequestBody UpdateOrganizationRequest request) {
        return ApiResponse.ok(organizationService.update(id, request));
    }
}
