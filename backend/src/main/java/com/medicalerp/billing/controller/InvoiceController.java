package com.medicalerp.billing.controller;

import com.medicalerp.billing.dto.BillingDtos.CancelInvoiceRequest;
import com.medicalerp.billing.dto.BillingDtos.CreateInvoiceRequest;
import com.medicalerp.billing.dto.BillingDtos.InvoiceDiscountRequest;
import com.medicalerp.billing.dto.BillingDtos.InvoiceResponse;
import com.medicalerp.billing.entity.InvoiceStatus;
import com.medicalerp.billing.service.InvoiceService;
import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@RestController
@RequestMapping("/api/v1/billing/invoices")
public class InvoiceController {

    private final InvoiceService invoiceService;

    public InvoiceController(InvoiceService invoiceService) {
        this.invoiceService = invoiceService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.BILLING_READ + "')")
    public ApiResponse<PageResponse<InvoiceResponse>> list(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) Long patientId,
            @RequestParam(required = false) InvoiceStatus status,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(invoiceService.list(branchId, patientId, status, from, to, search, page, size));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('" + Permissions.BILLING_WRITE + "')")
    public ApiResponse<InvoiceResponse> create(@Valid @RequestBody CreateInvoiceRequest request) {
        // BILLING_WRITE gates creation; InvoiceService additionally requires
        // BILLING_DISCOUNT when the request carries a positive discount.
        return ApiResponse.ok(invoiceService.create(request));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('" + Permissions.BILLING_READ + "')")
    public ApiResponse<InvoiceResponse> get(@PathVariable Long id) {
        return ApiResponse.ok(invoiceService.get(id));
    }

    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAuthority('" + Permissions.BILLING_WRITE + "')")
    public ApiResponse<InvoiceResponse> cancel(@PathVariable Long id,
                                                @Valid @RequestBody CancelInvoiceRequest request) {
        return ApiResponse.ok(invoiceService.cancel(id, request));
    }

    @PatchMapping("/{id}/discount")
    @PreAuthorize("hasAuthority('" + Permissions.BILLING_DISCOUNT + "')")
    public ApiResponse<InvoiceResponse> applyDiscount(@PathVariable Long id,
                                                       @Valid @RequestBody InvoiceDiscountRequest request) {
        return ApiResponse.ok(invoiceService.applyDiscount(id, request));
    }
}
