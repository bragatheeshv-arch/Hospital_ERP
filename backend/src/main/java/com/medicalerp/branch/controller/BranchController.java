package com.medicalerp.branch.controller;

import com.medicalerp.branch.dto.BranchDtos.BranchDto;
import com.medicalerp.branch.dto.BranchDtos.BranchStatusRequest;
import com.medicalerp.branch.dto.BranchDtos.BranchSummaryDto;
import com.medicalerp.branch.dto.BranchDtos.CreateBranchRequest;
import com.medicalerp.branch.dto.BranchDtos.UpdateBranchRequest;
import com.medicalerp.branch.service.BranchService;
import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/branches")
public class BranchController {

    private final BranchService branchService;

    public BranchController(BranchService branchService) {
        this.branchService = branchService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.BRANCH_READ + "')")
    public ApiResponse<PageResponse<BranchDto>> list(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Boolean active,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(branchService.list(search, active, page, size));
    }

    @GetMapping("/accessible")
    @PreAuthorize("hasAuthority('" + Permissions.BRANCH_READ + "')")
    public ApiResponse<List<BranchSummaryDto>> accessible() {
        return ApiResponse.ok(branchService.accessible());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.BRANCH_READ + "')")
    public ApiResponse<BranchDto> get(@PathVariable Long id) {
        return ApiResponse.ok(branchService.get(id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('" + Permissions.BRANCH_WRITE + "')")
    public ApiResponse<BranchDto> create(@Valid @RequestBody CreateBranchRequest request) {
        return ApiResponse.ok(branchService.create(request));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.BRANCH_WRITE + "')")
    public ApiResponse<BranchDto> update(@PathVariable Long id,
                                         @Valid @RequestBody UpdateBranchRequest request) {
        return ApiResponse.ok(branchService.update(id, request));
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasAuthority('" + Permissions.BRANCH_WRITE + "')")
    public ApiResponse<BranchDto> changeStatus(@PathVariable Long id,
                                               @Valid @RequestBody BranchStatusRequest request) {
        return ApiResponse.ok(branchService.changeStatus(id, request));
    }
}
