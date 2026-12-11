package com.medicalerp.billing.service;

import com.medicalerp.billing.dto.BillingDtos;
import com.medicalerp.billing.entity.Invoice;
import com.medicalerp.billing.entity.InvoiceItem;
import com.medicalerp.billing.entity.InvoiceStatus;
import com.medicalerp.billing.entity.Payment;
import com.medicalerp.billing.entity.Refund;
import com.medicalerp.billing.repository.InvoiceItemRepository;
import com.medicalerp.billing.repository.InvoiceRepository;
import com.medicalerp.billing.repository.PaymentRepository;
import com.medicalerp.billing.repository.RefundRepository;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserRepository;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Service
public class PaymentService {

    private final PaymentRepository paymentRepository;
    private final InvoiceRepository invoiceRepository;
    private final InvoiceItemRepository invoiceItemRepository;
    private final RefundRepository refundRepository;
    private final BranchRepository branchRepository;
    private final OrganizationRepository organizationRepository;
    private final UserRepository userRepository;
    private final AuditService auditService;
    private final BillingNumberGenerator numberGenerator;

    public PaymentService(PaymentRepository paymentRepository,
                          InvoiceRepository invoiceRepository,
                          InvoiceItemRepository invoiceItemRepository,
                          RefundRepository refundRepository,
                          BranchRepository branchRepository,
                          OrganizationRepository organizationRepository,
                          UserRepository userRepository,
                          AuditService auditService,
                          BillingNumberGenerator numberGenerator) {
        this.paymentRepository = paymentRepository;
        this.invoiceRepository = invoiceRepository;
        this.invoiceItemRepository = invoiceItemRepository;
        this.refundRepository = refundRepository;
        this.branchRepository = branchRepository;
        this.organizationRepository = organizationRepository;
        this.userRepository = userRepository;
        this.auditService = auditService;
        this.numberGenerator = numberGenerator;
    }

    @Transactional
    public BillingDtos.PaymentResponse recordPayment(BillingDtos.RecordPaymentRequest request) {
        Invoice invoice = invoiceRepository.findByIdForUpdate(request.invoiceId())
                .orElseThrow(() -> ApiException.notFound("Invoice"));
        assertAccess(invoice);
        if (invoice.getStatus() == InvoiceStatus.CANCELLED) {
            throw ApiException.conflict("Payments cannot be recorded against a cancelled invoice");
        }

        BigDecimal amount = money(request.amount());
        if (amount.signum() <= 0) {
            throw ApiException.badRequest("Payment amount must be greater than zero");
        }
        BigDecimal balance = money(invoice.getBalanceDue());
        if (balance.signum() <= 0) {
            throw ApiException.conflict("Invoice " + invoice.getInvoiceNumber() + " is already fully paid");
        }
        if (amount.compareTo(balance) > 0) {
            throw ApiException.badRequest("Payment amount exceeds the outstanding balance of "
                    + balance.toPlainString());
        }

        Instant receivedAt = Instant.now();
        Payment payment = new Payment();
        payment.setOrganizationId(invoice.getOrganizationId());
        payment.setBranchId(invoice.getBranchId());
        payment.setInvoiceId(invoice.getId());
        payment.setReceiptNumber(nextReceiptNumber(receivedAt));
        payment.setAmount(amount);
        payment.setMethod(request.method());
        payment.setReference(request.reference());
        payment.setReceivedBy(SecurityUtils.currentUserId());
        payment.setReceivedAt(receivedAt);
        payment.setNotes(request.notes());
        Payment saved = paymentRepository.save(payment);

        BigDecimal paid = money(invoice.getAmountPaid().add(amount));
        BigDecimal newBalance = money(invoice.getTotalAmount().subtract(paid));
        if (newBalance.signum() < 0) {
            newBalance = BigDecimal.ZERO;
        }
        invoice.setAmountPaid(paid);
        invoice.setBalanceDue(newBalance);
        invoice.setStatus(newBalance.signum() == 0 ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID);
        invoiceRepository.save(invoice);

        audit(AuditActions.PAYMENT_RECORDED, "payment", saved.getId(), saved.getOrganizationId(), saved.getBranchId(),
                "receipt=" + saved.getReceiptNumber() + " invoice=" + invoice.getInvoiceNumber()
                        + " amount=" + amount.toPlainString() + " method=" + saved.getMethod());
        return toResponse(saved, invoice.getInvoiceNumber(), fullName(saved.getReceivedBy()));
    }

    @Transactional
    public BillingDtos.RefundResponse refund(BillingDtos.CreateRefundRequest request) {
        Invoice invoice = invoiceRepository.findByIdForUpdate(request.invoiceId())
                .orElseThrow(() -> ApiException.notFound("Invoice"));
        assertAccess(invoice);
        if (invoice.getStatus() == InvoiceStatus.CANCELLED) {
            throw ApiException.conflict("A cancelled invoice cannot be refunded");
        }

        Payment payment = null;
        if (request.paymentId() != null) {
            payment = paymentRepository.findById(request.paymentId())
                    .orElseThrow(() -> ApiException.notFound("Payment"));
            if (!payment.getInvoiceId().equals(invoice.getId())) {
                throw ApiException.badRequest("Payment does not belong to the invoice being refunded");
            }
        }

        BigDecimal amount = money(request.amount());
        if (amount.signum() <= 0) {
            throw ApiException.badRequest("Refund amount must be greater than zero");
        }
        BigDecimal paid = money(invoice.getAmountPaid());
        if (amount.compareTo(paid) > 0) {
            throw ApiException.badRequest("Refund amount exceeds the amount paid on this invoice ("
                    + paid.toPlainString() + ")");
        }

        Instant refundedAt = Instant.now();
        Refund refund = new Refund();
        refund.setOrganizationId(invoice.getOrganizationId());
        refund.setBranchId(invoice.getBranchId());
        refund.setInvoiceId(invoice.getId());
        refund.setPaymentId(payment == null ? null : payment.getId());
        refund.setAmount(amount);
        refund.setReason(request.reason().trim());
        refund.setApprovedBy(SecurityUtils.currentUserId());
        refund.setRefundedAt(refundedAt);
        Refund saved = refundRepository.save(refund);

        BigDecimal newPaid = money(paid.subtract(amount));
        BigDecimal newBalance = money(invoice.getTotalAmount().subtract(newPaid));
        invoice.setAmountPaid(newPaid);
        invoice.setBalanceDue(newBalance);
        if (newPaid.signum() == 0) {
            // Everything the patient paid has been returned.
            invoice.setStatus(InvoiceStatus.REFUNDED);
        } else if (newBalance.signum() == 0) {
            invoice.setStatus(InvoiceStatus.PAID);
        } else {
            invoice.setStatus(InvoiceStatus.PARTIALLY_PAID);
        }
        invoiceRepository.save(invoice);

        audit(AuditActions.REFUND_RECORDED, "refund", saved.getId(), saved.getOrganizationId(), saved.getBranchId(),
                "invoice=" + invoice.getInvoiceNumber() + " amount=" + amount.toPlainString()
                        + (payment == null ? "" : " payment=" + payment.getReceiptNumber())
                        + " reason=" + saved.getReason());
        return new BillingDtos.RefundResponse(
                saved.getId(),
                saved.getOrganizationId(),
                saved.getBranchId(),
                saved.getInvoiceId(),
                invoice.getInvoiceNumber(),
                saved.getPaymentId(),
                saved.getAmount(),
                saved.getReason(),
                saved.getApprovedBy(),
                saved.getRefundedAt());
    }

    @Transactional(readOnly = true)
    public PageResponse<BillingDtos.PaymentResponse> list(Long branchId,
                                                          Long invoiceId,
                                                          LocalDate from,
                                                          LocalDate to,
                                                          int page,
                                                          int size) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        if (branchId != null) {
            SecurityUtils.assertBranchAccess(branchId);
        }
        if (from != null && to != null && from.isAfter(to)) {
            throw ApiException.badRequest("from must not be after to");
        }
        Instant fromInstant = from == null ? null : from.atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant toInstant = to == null ? null : to.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        boolean superAdmin = principal.getRoleCodes().contains("SUPER_ADMIN");

        Specification<Payment> specification = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (!superAdmin) {
                predicates.add(cb.equal(root.get("organizationId"), principal.getOrganizationId()));
            }
            if (branchId != null) {
                predicates.add(cb.equal(root.get("branchId"), branchId));
            } else if (!superAdmin) {
                Set<Long> allowedBranches = principal.getBranchIds();
                predicates.add(allowedBranches.isEmpty()
                        ? cb.disjunction()
                        : root.get("branchId").in(allowedBranches));
            }
            if (invoiceId != null) {
                predicates.add(cb.equal(root.get("invoiceId"), invoiceId));
            }
            if (fromInstant != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("receivedAt"), fromInstant));
            }
            if (toInstant != null) {
                predicates.add(cb.lessThan(root.get("receivedAt"), toInstant));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Page<Payment> result = paymentRepository.findAll(specification, pageRequest(page, size));
        List<Long> invoiceIds = result.getContent().stream().map(Payment::getInvoiceId).distinct().toList();
        Map<Long, String> invoiceNumbers = new HashMap<>();
        if (!invoiceIds.isEmpty()) {
            for (Invoice invoice : invoiceRepository.findAllById(invoiceIds)) {
                invoiceNumbers.put(invoice.getId(), invoice.getInvoiceNumber());
            }
        }
        Map<Long, String> receivers = new HashMap<>();
        List<Long> receiverIds = result.getContent().stream()
                .map(Payment::getReceivedBy).filter(java.util.Objects::nonNull).distinct().toList();
        if (!receiverIds.isEmpty()) {
            for (User user : userRepository.findAllById(receiverIds)) {
                receivers.put(user.getId(), user.getFullName());
            }
        }
        return PageResponse.from(result, payment -> toResponse(
                payment,
                invoiceNumbers.get(payment.getInvoiceId()),
                payment.getReceivedBy() == null ? null : receivers.get(payment.getReceivedBy())));
    }

    @Transactional(readOnly = true)
    public BillingDtos.ReceiptResponse receipt(Long paymentId) {
        Payment payment = paymentRepository.findById(paymentId)
                .orElseThrow(() -> ApiException.notFound("Payment"));
        SecurityUtils.assertBranchAccess(payment.getBranchId());
        SecurityUtils.assertOrganizationAccess(payment.getOrganizationId());

        Invoice invoice = invoiceRepository.findById(payment.getInvoiceId())
                .orElseThrow(() -> ApiException.notFound("Invoice"));
        Branch branch = branchRepository.findById(payment.getBranchId()).orElse(null);
        Organization organization = organizationRepository.findById(payment.getOrganizationId()).orElse(null);
        List<InvoiceItem> items = invoiceItemRepository.findByInvoiceIdOrderByIdAsc(invoice.getId());
        BigDecimal refunded = money(refundRepository.sumAmountByInvoiceId(invoice.getId()));

        return new BillingDtos.ReceiptResponse(
                organization == null ? null : organization.getName(),
                organization == null ? null : organization.getLegalName(),
                organization == null ? null : organization.getAddress(),
                branch == null ? null : branch.getName(),
                branch == null ? null : branch.getCode(),
                branch == null ? null : branch.getAddress(),
                branch == null ? null : branch.getCity(),
                branch == null ? null : branch.getContactNumber(),
                branch == null ? null : branch.getEmail(),
                invoice.getInvoiceNumber(),
                invoice.getPatientId(),
                invoice.getStatus(),
                invoice.getIssuedAt(),
                invoice.getDueAt(),
                items.stream().map(item -> new BillingDtos.ReceiptLine(
                        item.getItemType(),
                        item.getDescription(),
                        item.getQuantity(),
                        item.getUnitPrice(),
                        item.getLineTotal())).toList(),
                invoice.getSubtotal(),
                invoice.getDiscountAmount(),
                invoice.getTaxRate(),
                invoice.getTaxAmount(),
                invoice.getTotalAmount(),
                invoice.getAmountPaid(),
                invoice.getBalanceDue(),
                refunded,
                payment.getReceiptNumber(),
                payment.getAmount(),
                payment.getMethod(),
                payment.getReference(),
                payment.getReceivedAt(),
                fullName(payment.getReceivedBy()),
                payment.getNotes());
    }

    private String nextReceiptNumber(Instant receivedAt) {
        LocalDate day = LocalDate.ofInstant(receivedAt, ZoneOffset.UTC);
        String prefix = "RCPT-" + day.format(DateTimeFormatter.BASIC_ISO_DATE) + "-";
        String scope = "RECEIPT:" + day;
        // Self-heal: raise the sequence floor past any receipt already in the
        // table (e.g. hand-written seed rows) so allocation cannot collide.
        paymentRepository.findFirstByReceiptNumberStartingWithOrderByReceiptNumberDesc(prefix)
                .ifPresent(existing -> numberGenerator.advanceScopeToAtLeast(scope,
                        numericSuffix(existing.getReceiptNumber())));
        for (int attempt = 0; attempt < 5; attempt++) {
            long sequence = numberGenerator.next(scope);
            String candidate = prefix + String.format(Locale.ROOT, "%06d", sequence);
            if (!paymentRepository.existsByReceiptNumber(candidate)) {
                return candidate;
            }
        }
        throw ApiException.conflict("Unable to allocate a unique receipt number");
    }

    private void assertAccess(Invoice invoice) {
        SecurityUtils.assertBranchAccess(invoice.getBranchId());
        SecurityUtils.assertOrganizationAccess(invoice.getOrganizationId());
    }

    private static long numericSuffix(String number) {
        int dash = number.lastIndexOf('-');
        if (dash < 0 || dash == number.length() - 1) {
            return 0;
        }
        try {
            return Long.parseLong(number.substring(dash + 1));
        } catch (NumberFormatException ex) {
            return 0;
        }
    }

    private PageRequest pageRequest(int page, int size) {
        int pageNumber = Math.max(page, 0);
        int pageSize = Math.min(Math.max(size, 1), 100);
        return PageRequest.of(pageNumber, pageSize,
                Sort.by(Sort.Order.desc("receivedAt"), Sort.Order.desc("id")));
    }

    private BillingDtos.PaymentResponse toResponse(Payment payment, String invoiceNumber, String receivedByName) {
        return new BillingDtos.PaymentResponse(
                payment.getId(),
                payment.getOrganizationId(),
                payment.getBranchId(),
                payment.getInvoiceId(),
                invoiceNumber,
                payment.getReceiptNumber(),
                payment.getAmount(),
                payment.getMethod(),
                payment.getReference(),
                payment.getReceivedBy(),
                receivedByName,
                payment.getReceivedAt(),
                payment.getNotes());
    }

    private String fullName(Long userId) {
        if (userId == null) {
            return null;
        }
        return userRepository.findById(userId).map(User::getFullName).orElse(null);
    }

    private void audit(String action, String entityType, Long entityId,
                       Long organizationId, Long branchId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                organizationId,
                branchId,
                principal.getUserId(),
                principal.getEmail(),
                action,
                entityType,
                String.valueOf(entityId),
                details,
                CorrelationIdFilter.current(),
                null));
    }

    private static BigDecimal money(BigDecimal value) {
        return (value == null ? BigDecimal.ZERO : value).setScale(2, RoundingMode.HALF_UP);
    }
}
