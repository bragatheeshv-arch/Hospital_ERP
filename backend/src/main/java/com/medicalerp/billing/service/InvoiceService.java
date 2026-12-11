package com.medicalerp.billing.service;

import com.medicalerp.billing.dto.BillingDtos;
import com.medicalerp.billing.entity.Invoice;
import com.medicalerp.billing.entity.InvoiceItem;
import com.medicalerp.billing.entity.InvoiceStatus;
import com.medicalerp.billing.repository.InvoiceItemRepository;
import com.medicalerp.billing.repository.InvoiceRepository;
import com.medicalerp.billing.repository.PaymentRepository;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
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
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class InvoiceService {

    private static final BigDecimal HUNDRED = new BigDecimal("100");
    /** No canonical AuditActions constant exists for a discount change; keep the money trail explicit. */
    private static final String AUDIT_DISCOUNT_APPLIED = "INVOICE_DISCOUNT_APPLIED";

    private final InvoiceRepository invoiceRepository;
    private final InvoiceItemRepository invoiceItemRepository;
    private final PaymentRepository paymentRepository;
    private final BranchRepository branchRepository;
    private final AuditService auditService;
    private final BillingNumberGenerator numberGenerator;

    public InvoiceService(InvoiceRepository invoiceRepository,
                          InvoiceItemRepository invoiceItemRepository,
                          PaymentRepository paymentRepository,
                          BranchRepository branchRepository,
                          AuditService auditService,
                          BillingNumberGenerator numberGenerator) {
        this.invoiceRepository = invoiceRepository;
        this.invoiceItemRepository = invoiceItemRepository;
        this.paymentRepository = paymentRepository;
        this.branchRepository = branchRepository;
        this.auditService = auditService;
        this.numberGenerator = numberGenerator;
    }

    @Transactional
    public BillingDtos.InvoiceResponse create(BillingDtos.CreateInvoiceRequest request) {
        SecurityUtils.assertBranchAccess(request.branchId());
        Branch branch = branchRepository.findById(request.branchId())
                .orElseThrow(() -> ApiException.notFound("Branch"));
        Long organizationId = branch.getOrganization().getId();
        SecurityUtils.assertOrganizationAccess(organizationId);

        BigDecimal discount = money(request.discountAmount());
        if (discount.signum() < 0) {
            throw ApiException.badRequest("Discount cannot be negative");
        }
        if (discount.signum() > 0 && !SecurityUtils.currentPrincipal().hasPermission(Permissions.BILLING_DISCOUNT)) {
            throw ApiException.denied("BILLING_DISCOUNT permission is required to apply a discount");
        }
        BigDecimal taxRate = money(request.taxRate());
        if (taxRate.signum() < 0 || taxRate.compareTo(HUNDRED) > 0) {
            throw ApiException.badRequest("Tax rate must be between 0 and 100");
        }
        if (request.items() == null || request.items().isEmpty()) {
            throw ApiException.badRequest("An invoice needs at least one line item");
        }

        List<InvoiceItem> items = new ArrayList<>(request.items().size());
        BigDecimal subtotal = BigDecimal.ZERO;
        for (BillingDtos.InvoiceItemRequest line : request.items()) {
            if (line.itemType() == null) {
                throw ApiException.badRequest("Every line item needs an item type");
            }
            if (line.description() == null || line.description().isBlank()) {
                throw ApiException.badRequest("Every line item needs a description");
            }
            if (line.quantity() == null || line.quantity() < 1) {
                throw ApiException.badRequest("Item quantity must be at least 1");
            }
            BigDecimal unitPrice = money(line.unitPrice());
            if (unitPrice.signum() < 0) {
                throw ApiException.badRequest("Unit price cannot be negative");
            }
            BigDecimal lineTotal = money(unitPrice.multiply(BigDecimal.valueOf(line.quantity())));

            InvoiceItem item = new InvoiceItem();
            item.setItemType(line.itemType());
            item.setDescription(line.description().trim());
            item.setReferenceId(line.referenceId());
            item.setQuantity(line.quantity());
            item.setUnitPrice(unitPrice);
            item.setLineTotal(lineTotal);
            items.add(item);
            subtotal = subtotal.add(lineTotal);
        }
        subtotal = money(subtotal);
        if (discount.compareTo(subtotal) > 0) {
            throw ApiException.badRequest("Discount cannot exceed the invoice subtotal");
        }

        BigDecimal taxable = subtotal.subtract(discount);
        BigDecimal taxAmount = money(taxable.multiply(taxRate).divide(HUNDRED, 4, RoundingMode.HALF_UP));
        BigDecimal total = money(taxable.add(taxAmount));

        Invoice invoice = new Invoice();
        invoice.setOrganizationId(organizationId);
        invoice.setBranchId(branch.getId());
        invoice.setPatientId(request.patientId());
        invoice.setInvoiceNumber(nextInvoiceNumber(branch));
        invoice.setStatus(InvoiceStatus.UNPAID);
        invoice.setSubtotal(subtotal);
        invoice.setDiscountAmount(discount);
        invoice.setTaxRate(taxRate);
        invoice.setTaxAmount(taxAmount);
        invoice.setTotalAmount(total);
        invoice.setAmountPaid(BigDecimal.ZERO);
        invoice.setBalanceDue(total);
        invoice.setNotes(request.notes());
        invoice.setIssuedAt(Instant.now());
        invoice.setDueAt(request.dueAt());
        invoice.setCreatedBy(SecurityUtils.currentUserId());
        Invoice saved = invoiceRepository.save(invoice);

        for (InvoiceItem item : items) {
            item.setInvoiceId(saved.getId());
        }
        invoiceItemRepository.saveAll(items);

        audit(AuditActions.INVOICE_CREATED, "invoice", saved.getId(), saved.getOrganizationId(), saved.getBranchId(),
                "number=" + saved.getInvoiceNumber() + " total=" + total.toPlainString()
                        + " items=" + items.size());
        return toResponse(saved, items);
    }

    @Transactional(readOnly = true)
    public BillingDtos.InvoiceResponse get(Long invoiceId) {
        Invoice invoice = invoiceRepository.findById(invoiceId)
                .orElseThrow(() -> ApiException.notFound("Invoice"));
        assertAccess(invoice);
        return toResponse(invoice, invoiceItemRepository.findByInvoiceIdOrderByIdAsc(invoiceId));
    }

    @Transactional(readOnly = true)
    public PageResponse<BillingDtos.InvoiceResponse> list(Long branchId,
                                                          Long patientId,
                                                          InvoiceStatus status,
                                                          LocalDate from,
                                                          LocalDate to,
                                                          String search,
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
        String needle = search == null || search.isBlank() ? null : "%" + search.trim().toLowerCase(Locale.ROOT) + "%";

        Specification<Invoice> specification = (root, query, cb) -> {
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
            if (patientId != null) {
                predicates.add(cb.equal(root.get("patientId"), patientId));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            if (fromInstant != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("issuedAt"), fromInstant));
            }
            if (toInstant != null) {
                predicates.add(cb.lessThan(root.get("issuedAt"), toInstant));
            }
            if (needle != null) {
                predicates.add(cb.like(cb.lower(root.get("invoiceNumber")), needle));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Page<Invoice> result = invoiceRepository.findAll(specification, pageRequest(page, size, "issuedAt"));
        Map<Long, List<InvoiceItem>> itemsByInvoice = itemsByInvoice(result.getContent());
        return PageResponse.from(result,
                invoice -> toResponse(invoice, itemsByInvoice.getOrDefault(invoice.getId(), List.of())));
    }

    @Transactional
    public BillingDtos.InvoiceResponse cancel(Long invoiceId, BillingDtos.CancelInvoiceRequest request) {
        Invoice invoice = invoiceRepository.findByIdForUpdate(invoiceId)
                .orElseThrow(() -> ApiException.notFound("Invoice"));
        assertAccess(invoice);
        if (invoice.getStatus() == InvoiceStatus.CANCELLED) {
            throw ApiException.conflict("Invoice " + invoice.getInvoiceNumber() + " is already cancelled");
        }
        if (invoice.getAmountPaid().signum() > 0) {
            throw ApiException.conflict("Invoice cannot be cancelled after a payment has been recorded");
        }

        invoice.setStatus(InvoiceStatus.CANCELLED);
        invoice.setCancelledReason(request.reason().trim());
        invoice.setBalanceDue(BigDecimal.ZERO);
        Invoice saved = invoiceRepository.save(invoice);

        audit(AuditActions.INVOICE_CANCELLED, "invoice", saved.getId(), saved.getOrganizationId(), saved.getBranchId(),
                "number=" + saved.getInvoiceNumber() + " reason=" + saved.getCancelledReason());
        return toResponse(saved, invoiceItemRepository.findByInvoiceIdOrderByIdAsc(saved.getId()));
    }

    @Transactional
    public BillingDtos.InvoiceResponse applyDiscount(Long invoiceId, BillingDtos.InvoiceDiscountRequest request) {
        if (!SecurityUtils.currentPrincipal().hasPermission(Permissions.BILLING_DISCOUNT)) {
            throw ApiException.denied("BILLING_DISCOUNT permission is required to change a discount");
        }
        Invoice invoice = invoiceRepository.findByIdForUpdate(invoiceId)
                .orElseThrow(() -> ApiException.notFound("Invoice"));
        assertAccess(invoice);
        if (invoice.getStatus() == InvoiceStatus.CANCELLED) {
            throw ApiException.conflict("A cancelled invoice cannot be discounted");
        }
        if (invoice.getStatus() != InvoiceStatus.UNPAID) {
            throw ApiException.conflict("Discounts can only be applied to unpaid invoices");
        }
        if (invoice.getAmountPaid().signum() > 0 || paymentRepository.existsByInvoiceId(invoice.getId())) {
            throw ApiException.conflict("Discounts cannot be applied after a payment has been recorded");
        }

        BigDecimal amount = money(request.amount());
        if (amount.signum() < 0) {
            throw ApiException.badRequest("Discount cannot be negative");
        }
        if (amount.compareTo(invoice.getSubtotal()) > 0) {
            throw ApiException.badRequest("Discount cannot exceed the invoice subtotal");
        }

        BigDecimal taxable = invoice.getSubtotal().subtract(amount);
        BigDecimal taxAmount = money(taxable.multiply(invoice.getTaxRate()).divide(HUNDRED, 4, RoundingMode.HALF_UP));
        BigDecimal total = money(taxable.add(taxAmount));

        invoice.setDiscountAmount(amount);
        invoice.setTaxAmount(taxAmount);
        invoice.setTotalAmount(total);
        invoice.setAmountPaid(BigDecimal.ZERO);
        invoice.setBalanceDue(total);
        // A fully discounted invoice has nothing left to collect.
        invoice.setStatus(total.signum() == 0 ? InvoiceStatus.PAID : InvoiceStatus.UNPAID);
        Invoice saved = invoiceRepository.save(invoice);

        audit(AUDIT_DISCOUNT_APPLIED, "invoice", saved.getId(), saved.getOrganizationId(), saved.getBranchId(),
                "discount=" + amount.toPlainString() + " total=" + total.toPlainString()
                        + " reason=" + request.reason());
        return toResponse(saved, invoiceItemRepository.findByInvoiceIdOrderByIdAsc(saved.getId()));
    }

    private void assertAccess(Invoice invoice) {
        SecurityUtils.assertBranchAccess(invoice.getBranchId());
        SecurityUtils.assertOrganizationAccess(invoice.getOrganizationId());
    }

    private String nextInvoiceNumber(Branch branch) {
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        String code = branch.getCode();
        if (code.length() > 16) {
            code = code.substring(0, 16);
        }
        String prefix = "INV-" + code + "-" + today.getYear() + "-";
        String scope = "INVOICE:" + branch.getId() + ":" + today.getYear();
        // Self-heal: raise the sequence floor past any number already in the
        // table (e.g. hand-written seed rows) so allocation cannot collide.
        invoiceRepository.findFirstByInvoiceNumberStartingWithOrderByInvoiceNumberDesc(prefix)
                .ifPresent(existing -> numberGenerator.advanceScopeToAtLeast(scope,
                        numericSuffix(existing.getInvoiceNumber())));
        for (int attempt = 0; attempt < 5; attempt++) {
            long sequence = numberGenerator.next(scope);
            String candidate = prefix + String.format(Locale.ROOT, "%06d", sequence);
            if (!invoiceRepository.existsByInvoiceNumber(candidate)) {
                return candidate;
            }
        }
        throw ApiException.conflict("Unable to allocate a unique invoice number");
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

    private PageRequest pageRequest(int page, int size, String sortProperty) {
        int pageNumber = Math.max(page, 0);
        int pageSize = Math.min(Math.max(size, 1), 100);
        return PageRequest.of(pageNumber, pageSize,
                Sort.by(Sort.Order.desc(sortProperty), Sort.Order.desc("id")));
    }

    private Map<Long, List<InvoiceItem>> itemsByInvoice(List<Invoice> invoices) {
        if (invoices.isEmpty()) {
            return Map.of();
        }
        List<Long> ids = invoices.stream().map(Invoice::getId).toList();
        return invoiceItemRepository.findByInvoiceIdInOrderByInvoiceIdAscIdAsc(ids).stream()
                .collect(Collectors.groupingBy(InvoiceItem::getInvoiceId, LinkedHashMap::new, Collectors.toList()));
    }

    private BillingDtos.InvoiceResponse toResponse(Invoice invoice, List<InvoiceItem> items) {
        return new BillingDtos.InvoiceResponse(
                invoice.getId(),
                invoice.getOrganizationId(),
                invoice.getBranchId(),
                invoice.getInvoiceNumber(),
                invoice.getPatientId(),
                invoice.getStatus(),
                invoice.getSubtotal(),
                invoice.getDiscountAmount(),
                invoice.getTaxRate(),
                invoice.getTaxAmount(),
                invoice.getTotalAmount(),
                invoice.getAmountPaid(),
                invoice.getBalanceDue(),
                invoice.getNotes(),
                invoice.getIssuedAt(),
                invoice.getDueAt(),
                invoice.getCreatedBy(),
                invoice.getCancelledReason(),
                invoice.getCreatedAt(),
                items.stream().map(this::toItemResponse).toList());
    }

    private BillingDtos.InvoiceItemResponse toItemResponse(InvoiceItem item) {
        return new BillingDtos.InvoiceItemResponse(
                item.getId(),
                item.getItemType(),
                item.getDescription(),
                item.getReferenceId(),
                item.getQuantity(),
                item.getUnitPrice(),
                item.getLineTotal());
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
