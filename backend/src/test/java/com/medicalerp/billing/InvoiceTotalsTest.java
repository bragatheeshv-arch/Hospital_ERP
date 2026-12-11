package com.medicalerp.billing;

import com.medicalerp.billing.dto.BillingDtos;
import com.medicalerp.billing.entity.InvoiceItemType;
import com.medicalerp.billing.entity.InvoiceStatus;
import com.medicalerp.billing.entity.PaymentMethod;
import com.medicalerp.billing.service.BillingNumberGenerator;
import com.medicalerp.billing.service.InvoiceService;
import com.medicalerp.billing.service.PaymentService;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.patient.entity.Patient;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.support.TestDataFactory;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

/**
 * Invoice money arithmetic (InvoiceService) and payment/refund state
 * transitions (PaymentService), all at scale 2 HALF_UP via the services'
 * money() helper:
 * line = round(unitPrice) * qty rounded again, tax = round((subtotal -
 * discount) * rate / 100) computed at scale 4 then rounded to scale 2,
 * total = taxable + tax.
 *
 * <p><b>H2 adaptation:</b> {@link BillingNumberGenerator} is a
 * {@code @MockitoBean} here (sequence numbers only, irrelevant to money
 * assertions). The real generator issues one native MySQL
 * {@code INSERT ... ON DUPLICATE KEY UPDATE} against
 * {@code billing_number_sequences} — a table that exists only in the
 * Flyway V7 migration, which is disabled on H2, and syntax H2 does not
 * accept. Stubbing the generator keeps the tests about totals/transitions;
 * against MySQL/Flyway the real generator allocates the same numbers.</p>
 *
 * <p>Each rejection scenario is its own test method so the service
 * transaction that threw is never asked to write again in that test.</p>
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class InvoiceTotalsTest {

    @Autowired
    private InvoiceService invoiceService;

    @Autowired
    private PaymentService paymentService;

    @Autowired
    private TestDataFactory factory;

    @MockitoBean
    private BillingNumberGenerator billingNumberGenerator;

    private final AtomicLong sequence = new AtomicLong();

    private Branch branch;
    private Patient patient;

    @BeforeEach
    void setUp() {
        sequence.set(0);
        when(billingNumberGenerator.next(anyString()))
                .thenAnswer(invocation -> sequence.incrementAndGet());

        Organization organization = factory.createOrganization();
        branch = factory.createBranch(organization);
        patient = factory.createPatient(organization, branch);

        var user = factory.createUserWithPermissions(organization, branch, List.of(branch),
                "billing.user@mederp.test", "BillingPassw0rd!",
                Permissions.BILLING_READ, Permissions.BILLING_WRITE,
                Permissions.BILLING_DISCOUNT, Permissions.BILLING_REFUND,
                Permissions.PATIENT_READ);
        factory.authenticate(user);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private BillingDtos.InvoiceItemRequest item(InvoiceItemType type, String description,
                                                int quantity, String unitPrice) {
        return new BillingDtos.InvoiceItemRequest(type, description, null, quantity, new BigDecimal(unitPrice));
    }

    private BillingDtos.InvoiceResponse createInvoice(List<BillingDtos.InvoiceItemRequest> items,
                                                      String discountAmount, String taxRate) {
        return invoiceService.create(new BillingDtos.CreateInvoiceRequest(
                branch.getId(), patient.getId(), items,
                new BigDecimal(discountAmount), new BigDecimal(taxRate), null, null));
    }

    private BillingDtos.InvoiceResponse simpleInvoice(String unitPrice) {
        return createInvoice(List.of(item(InvoiceItemType.OTHER, "Service", 1, unitPrice)), "0.00", "0.00");
    }

    private void pay(long invoiceId, String amount) {
        paymentService.recordPayment(new BillingDtos.RecordPaymentRequest(
                invoiceId, new BigDecimal(amount), PaymentMethod.CASH, null, null));
    }

    private void refund(long invoiceId, String amount) {
        paymentService.refund(new BillingDtos.CreateRefundRequest(
                invoiceId, null, new BigDecimal(amount), "Patient request"));
    }

    @Test
    void totalsUseHalfUpAtEveryStep() {
        // 33.335 -> 33.34 per unit (HALF_UP scale 2), x3 = 100.02;
        // 10.005 -> 10.01 x1. Subtotal 110.03, discount 10.03 -> taxable 100.00,
        // tax 7.5% = 7.50, total 107.50.
        BillingDtos.InvoiceResponse invoice = createInvoice(List.of(
                item(InvoiceItemType.CONSULTATION, "Consult", 3, "33.335"),
                item(InvoiceItemType.PROCEDURE, "Procedure", 1, "10.005")),
                "10.03", "7.50");

        assertEquals(InvoiceStatus.UNPAID, invoice.status());
        assertThat(invoice.items()).hasSize(2);
        assertThat(invoice.items().get(0).unitPrice()).isEqualByComparingTo("33.34");
        assertThat(invoice.items().get(0).lineTotal()).isEqualByComparingTo("100.02");
        assertThat(invoice.items().get(1).unitPrice()).isEqualByComparingTo("10.01");
        assertThat(invoice.items().get(1).lineTotal()).isEqualByComparingTo("10.01");
        assertThat(invoice.subtotal()).isEqualByComparingTo("110.03");
        assertThat(invoice.discountAmount()).isEqualByComparingTo("10.03");
        assertThat(invoice.taxAmount()).isEqualByComparingTo("7.50");
        assertThat(invoice.totalAmount()).isEqualByComparingTo("107.50");
        assertThat(invoice.amountPaid()).isEqualByComparingTo("0.00");
        assertThat(invoice.balanceDue()).isEqualByComparingTo("107.50");

        // Tax rounding: 99.99 * 8.25% = 8.249175 -> 8.25 (scale-4 step, then scale 2).
        BillingDtos.InvoiceResponse rounded = createInvoice(
                List.of(item(InvoiceItemType.OTHER, "Service", 1, "99.99")), "0.00", "8.25");
        assertThat(rounded.subtotal()).isEqualByComparingTo("99.99");
        assertThat(rounded.taxAmount()).isEqualByComparingTo("8.25");
        assertThat(rounded.totalAmount()).isEqualByComparingTo("108.24");
        assertThat(rounded.balanceDue()).isEqualByComparingTo("108.24");
    }

    @Test
    void paymentsMoveUnpaidToPartiallyPaidToPaid() {
        BillingDtos.InvoiceResponse invoice = simpleInvoice("100.00");
        assertEquals(InvoiceStatus.UNPAID, invoice.status());

        pay(invoice.id(), "40.00");
        BillingDtos.InvoiceResponse partiallyPaid = invoiceService.get(invoice.id());
        assertEquals(InvoiceStatus.PARTIALLY_PAID, partiallyPaid.status());
        assertThat(partiallyPaid.amountPaid()).isEqualByComparingTo("40.00");
        assertThat(partiallyPaid.balanceDue()).isEqualByComparingTo("60.00");

        pay(invoice.id(), "60.00");
        BillingDtos.InvoiceResponse paid = invoiceService.get(invoice.id());
        assertEquals(InvoiceStatus.PAID, paid.status());
        assertThat(paid.amountPaid()).isEqualByComparingTo("100.00");
        assertThat(paid.balanceDue()).isEqualByComparingTo("0.00");
    }

    @Test
    void overpaymentBeyondBalanceIsRejected() {
        BillingDtos.InvoiceResponse invoice = simpleInvoice("50.00");

        ApiException ex = assertThrows(ApiException.class, () -> pay(invoice.id(), "50.01"));
        assertEquals(ErrorCode.BUSINESS_RULE_VIOLATION, ex.getCode());
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatus());
        assertThat(ex.getMessage()).contains("exceeds the outstanding balance");
    }

    @Test
    void refundAboveAmountPaidIsRejected() {
        BillingDtos.InvoiceResponse invoice = simpleInvoice("80.00");
        pay(invoice.id(), "80.00");
        assertEquals(InvoiceStatus.PAID, invoiceService.get(invoice.id()).status());

        ApiException ex = assertThrows(ApiException.class, () -> refund(invoice.id(), "80.01"));
        assertEquals(ErrorCode.BUSINESS_RULE_VIOLATION, ex.getCode());
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatus());
        assertThat(ex.getMessage()).contains("exceeds the amount paid");
    }

    @Test
    void refundsWithinAmountPaidWalkBackPaidThenRefunded() {
        BillingDtos.InvoiceResponse invoice = simpleInvoice("80.00");
        pay(invoice.id(), "80.00");

        refund(invoice.id(), "30.00");
        BillingDtos.InvoiceResponse partiallyRefunded = invoiceService.get(invoice.id());
        assertEquals(InvoiceStatus.PARTIALLY_PAID, partiallyRefunded.status());
        assertThat(partiallyRefunded.amountPaid()).isEqualByComparingTo("50.00");
        assertThat(partiallyRefunded.balanceDue()).isEqualByComparingTo("30.00");

        refund(invoice.id(), "50.00");
        BillingDtos.InvoiceResponse refunded = invoiceService.get(invoice.id());
        assertEquals(InvoiceStatus.REFUNDED, refunded.status());
        assertThat(refunded.amountPaid()).isEqualByComparingTo("0.00");
        assertThat(refunded.balanceDue()).isEqualByComparingTo("80.00");
    }
}
