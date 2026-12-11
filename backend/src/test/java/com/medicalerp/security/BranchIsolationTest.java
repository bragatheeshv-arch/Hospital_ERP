package com.medicalerp.security;

import com.medicalerp.billing.entity.Invoice;
import com.medicalerp.billing.entity.InvoiceStatus;
import com.medicalerp.billing.repository.InvoiceRepository;
import com.medicalerp.billing.service.InvoiceService;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.patient.entity.Patient;
import com.medicalerp.patient.service.PatientService;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.support.TestDataFactory;
import com.medicalerp.user.entity.User;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * Branch isolation is enforced by {@link SecurityUtils#assertBranchAccess}
 * (single choke point): a user assigned only to branch A is denied branch B
 * records, while SUPER_ADMIN passes {@code canAccessBranch} for any branch.
 *
 * <p>Invoice fixtures here are persisted directly through
 * {@link InvoiceRepository} — {@code InvoiceService.create} is covered in
 * {@code InvoiceTotalsTest} and needs the (stubbed there) billing number
 * generator; isolation only needs a row in branch B to guard.</p>
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class BranchIsolationTest {

    @Autowired
    private TestDataFactory factory;

    @Autowired
    private PatientService patientService;

    @Autowired
    private InvoiceService invoiceService;

    @Autowired
    private InvoiceRepository invoiceRepository;

    private Branch branchA;
    private Branch branchB;
    private Patient patientA;
    private Patient patientB;
    private Invoice invoiceA;
    private Invoice invoiceB;
    private User userA;
    private User superAdmin;

    @BeforeEach
    void setUp() {
        Organization organization = factory.createOrganization();
        branchA = factory.createBranch(organization);
        branchB = factory.createBranch(organization);

        patientA = factory.createPatient(organization, branchA);
        patientB = factory.createPatient(organization, branchB);
        invoiceA = invoiceIn(organization, branchA, patientA);
        invoiceB = invoiceIn(organization, branchB, patientB);

        userA = factory.createUserWithPermissions(organization, branchA, List.of(branchA),
                "branch.a.user@mederp.test", "BranchPassw0rd!",
                Permissions.PATIENT_READ, Permissions.BILLING_READ);
        superAdmin = factory.createSuperAdmin(organization, "super.admin@mederp.test", "SuperPassw0rd!");
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private Invoice invoiceIn(Organization organization, Branch branch, Patient patient) {
        Invoice invoice = new Invoice();
        invoice.setOrganizationId(organization.getId());
        invoice.setBranchId(branch.getId());
        invoice.setInvoiceNumber("INV-TEST-" + branch.getCode() + "-000001");
        invoice.setPatientId(patient.getId());
        invoice.setStatus(InvoiceStatus.UNPAID);
        invoice.setSubtotal(new BigDecimal("100.00"));
        invoice.setDiscountAmount(BigDecimal.ZERO);
        invoice.setTaxRate(BigDecimal.ZERO);
        invoice.setTaxAmount(BigDecimal.ZERO);
        invoice.setTotalAmount(new BigDecimal("100.00"));
        invoice.setAmountPaid(BigDecimal.ZERO);
        invoice.setBalanceDue(new BigDecimal("100.00"));
        invoice.setIssuedAt(Instant.now());
        return invoiceRepository.save(invoice);
    }

    @Test
    void branchAUserIsDeniedBranchB() {
        factory.authenticate(userA);

        ApiException ex = assertThrows(ApiException.class,
                () -> SecurityUtils.assertBranchAccess(branchB.getId()));
        assertEquals(ErrorCode.BRANCH_ACCESS_DENIED, ex.getCode());
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatus());

        assertDoesNotThrow(() -> SecurityUtils.assertBranchAccess(branchA.getId()));
    }

    @Test
    void branchAUserCannotReadBranchBPatient() {
        factory.authenticate(userA);

        assertNotNull(patientService.get(patientA.getId()));

        ApiException ex = assertThrows(ApiException.class,
                () -> patientService.get(patientB.getId()));
        assertEquals(ErrorCode.BRANCH_ACCESS_DENIED, ex.getCode());
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatus());
    }

    @Test
    void branchAUserCannotReadBranchBInvoice() {
        factory.authenticate(userA);

        assertNotNull(invoiceService.get(invoiceA.getId()));

        ApiException ex = assertThrows(ApiException.class,
                () -> invoiceService.get(invoiceB.getId()));
        assertEquals(ErrorCode.BRANCH_ACCESS_DENIED, ex.getCode());
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatus());
    }

    @Test
    void superAdminBypassesBranchIsolation() {
        factory.authenticate(superAdmin);

        assertDoesNotThrow(() -> SecurityUtils.assertBranchAccess(branchA.getId()));
        assertDoesNotThrow(() -> SecurityUtils.assertBranchAccess(branchB.getId()));
        assertNotNull(patientService.get(patientB.getId()));
        assertNotNull(invoiceService.get(invoiceB.getId()));
    }
}
