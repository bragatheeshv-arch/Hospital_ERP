package com.medicalerp.billing.controller;

import com.medicalerp.billing.dto.BillingDtos.CreateRefundRequest;
import com.medicalerp.billing.dto.BillingDtos.RefundResponse;
import com.medicalerp.billing.service.PaymentService;
import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.role.entity.Permissions;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Refunds are created against an invoice via the body ({@code invoiceId} plus
 * optional {@code paymentId}), matching {@code PaymentService.refund} and the
 * frontend consumer in {@code src/services/billing.ts}. No list endpoint:
 * neither the frontend nor {@code PaymentService} exposes one.
 */
@RestController
@RequestMapping("/api/v1/billing/refunds")
public class RefundController {

    private final PaymentService paymentService;

    public RefundController(PaymentService paymentService) {
        this.paymentService = paymentService;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('" + Permissions.BILLING_REFUND + "')")
    public ApiResponse<RefundResponse> createRefund(@Valid @RequestBody CreateRefundRequest request) {
        return ApiResponse.ok(paymentService.refund(request));
    }
}
