package com.medicalerp.billing.controller;

import com.medicalerp.billing.dto.BillingDtos.PaymentResponse;
import com.medicalerp.billing.dto.BillingDtos.ReceiptResponse;
import com.medicalerp.billing.dto.BillingDtos.RecordPaymentRequest;
import com.medicalerp.billing.service.PaymentService;
import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@RestController
@RequestMapping("/api/v1/billing/payments")
public class PaymentController {

    private final PaymentService paymentService;

    public PaymentController(PaymentService paymentService) {
        this.paymentService = paymentService;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('" + Permissions.BILLING_WRITE + "')")
    public ApiResponse<PaymentResponse> recordPayment(@Valid @RequestBody RecordPaymentRequest request) {
        return ApiResponse.ok(paymentService.recordPayment(request));
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.BILLING_READ + "')")
    public ApiResponse<PageResponse<PaymentResponse>> list(
            @RequestParam(required = false) Long branchId,
            @RequestParam(required = false) Long invoiceId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(paymentService.list(branchId, invoiceId, from, to, page, size));
    }

    @GetMapping("/{id}/receipt")
    @PreAuthorize("hasAuthority('" + Permissions.BILLING_READ + "')")
    public ApiResponse<ReceiptResponse> receipt(@PathVariable Long id) {
        return ApiResponse.ok(paymentService.receipt(id));
    }
}
