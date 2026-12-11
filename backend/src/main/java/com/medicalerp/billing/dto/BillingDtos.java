package com.medicalerp.billing.dto;

import com.medicalerp.billing.entity.InvoiceItemType;
import com.medicalerp.billing.entity.InvoiceStatus;
import com.medicalerp.billing.entity.PaymentMethod;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** Request and response payloads for the billing module. No entities leave a controller. */
public final class BillingDtos {

    private BillingDtos() {}

    // ---- requests ----------------------------------------------------------

    public record InvoiceItemRequest(
            @NotNull InvoiceItemType itemType,
            @NotBlank @Size(max = 250) String description,
            Long referenceId,
            @NotNull @Min(1) @Max(100000) Integer quantity,
            @NotNull @DecimalMin(value = "0.00") @Digits(integer = 10, fraction = 2) BigDecimal unitPrice
    ) {}

    public record CreateInvoiceRequest(
            @NotNull Long branchId,
            @NotNull Long patientId,
            @NotEmpty @Size(max = 100) @Valid List<InvoiceItemRequest> items,
            @DecimalMin(value = "0.00") @Digits(integer = 10, fraction = 2) BigDecimal discountAmount,
            @DecimalMin(value = "0.00") @DecimalMax(value = "100.00") @Digits(integer = 3, fraction = 2) BigDecimal taxRate,
            @Size(max = 1000) String notes,
            LocalDate dueAt
    ) {}

    public record CancelInvoiceRequest(
            @NotBlank @Size(max = 500) String reason
    ) {}

    public record InvoiceDiscountRequest(
            @NotNull @DecimalMin(value = "0.00") @Digits(integer = 10, fraction = 2) BigDecimal amount,
            @NotBlank @Size(max = 500) String reason
    ) {}

    public record RecordPaymentRequest(
            @NotNull Long invoiceId,
            @NotNull @DecimalMin(value = "0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount,
            @NotNull PaymentMethod method,
            @Size(max = 120) String reference,
            @Size(max = 1000) String notes
    ) {}

    public record CreateRefundRequest(
            @NotNull Long invoiceId,
            Long paymentId,
            @NotNull @DecimalMin(value = "0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount,
            @NotBlank @Size(max = 500) String reason
    ) {}

    // ---- invoice responses -------------------------------------------------

    public record InvoiceItemResponse(
            Long id,
            InvoiceItemType itemType,
            String description,
            Long referenceId,
            Integer quantity,
            BigDecimal unitPrice,
            BigDecimal lineTotal
    ) {}

    public record InvoiceResponse(
            Long id,
            Long organizationId,
            Long branchId,
            String invoiceNumber,
            Long patientId,
            InvoiceStatus status,
            BigDecimal subtotal,
            BigDecimal discountAmount,
            BigDecimal taxRate,
            BigDecimal taxAmount,
            BigDecimal totalAmount,
            BigDecimal amountPaid,
            BigDecimal balanceDue,
            String notes,
            Instant issuedAt,
            LocalDate dueAt,
            Long createdBy,
            String cancelledReason,
            Instant createdAt,
            List<InvoiceItemResponse> items
    ) {}

    // ---- payment / refund responses ---------------------------------------

    public record PaymentResponse(
            Long id,
            Long organizationId,
            Long branchId,
            Long invoiceId,
            String invoiceNumber,
            String receiptNumber,
            BigDecimal amount,
            PaymentMethod method,
            String reference,
            Long receivedBy,
            String receivedByName,
            Instant receivedAt,
            String notes
    ) {}

    public record RefundResponse(
            Long id,
            Long organizationId,
            Long branchId,
            Long invoiceId,
            String invoiceNumber,
            Long paymentId,
            BigDecimal amount,
            String reason,
            Long approvedBy,
            Instant refundedAt
    ) {}

    public record ReceiptLine(
            InvoiceItemType itemType,
            String description,
            Integer quantity,
            BigDecimal unitPrice,
            BigDecimal lineTotal
    ) {}

    public record ReceiptResponse(
            String organizationName,
            String organizationLegalName,
            String organizationAddress,
            String branchName,
            String branchCode,
            String branchAddress,
            String branchCity,
            String branchContactNumber,
            String branchEmail,
            String invoiceNumber,
            Long patientId,
            InvoiceStatus invoiceStatus,
            Instant issuedAt,
            LocalDate dueAt,
            List<ReceiptLine> items,
            BigDecimal subtotal,
            BigDecimal discountAmount,
            BigDecimal taxRate,
            BigDecimal taxAmount,
            BigDecimal totalAmount,
            BigDecimal amountPaid,
            BigDecimal balanceDue,
            BigDecimal refundedAmount,
            String receiptNumber,
            BigDecimal paymentAmount,
            PaymentMethod paymentMethod,
            String paymentReference,
            Instant receivedAt,
            String receivedByName,
            String notes
    ) {}

    // ---- report responses --------------------------------------------------

    public record MethodTotal(
            PaymentMethod method,
            long count,
            BigDecimal amount
    ) {}

    public record DailyCollectionResponse(
            Long branchId,
            LocalDate date,
            long paymentCount,
            BigDecimal grossAmount,
            BigDecimal refundAmount,
            BigDecimal netAmount,
            List<MethodTotal> byMethod
    ) {}

    public record OutstandingResponse(
            Long branchId,
            Instant asOf,
            long invoiceCount,
            BigDecimal totalOutstanding,
            String currency
    ) {}

    public record BranchSummaryResponse(
            Long branchId,
            String branchCode,
            String branchName,
            LocalDate from,
            LocalDate to,
            long invoiceCount,
            long paymentCount,
            BigDecimal invoicedTotal,
            BigDecimal discountTotal,
            BigDecimal taxTotal,
            BigDecimal collectedTotal,
            BigDecimal refundedTotal,
            BigDecimal netCollected,
            BigDecimal outstandingBalance
    ) {}

    public record OrganizationSummaryResponse(
            Long organizationId,
            String organizationName,
            LocalDate from,
            LocalDate to,
            long invoiceCount,
            long paymentCount,
            BigDecimal invoicedTotal,
            BigDecimal discountTotal,
            BigDecimal taxTotal,
            BigDecimal collectedTotal,
            BigDecimal refundedTotal,
            BigDecimal netCollected,
            BigDecimal outstandingBalance,
            List<BranchSummaryResponse> branches
    ) {}
}
