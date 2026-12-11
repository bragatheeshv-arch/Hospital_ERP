package com.medicalerp.security;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.support.TestDataFactory;
import com.medicalerp.user.entity.User;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * {@code @PreAuthorize("hasAuthority('PATIENT_READ')")} on
 * {@code GET /api/v1/patients} is the gate under test.
 *
 * <p>Principals are real {@link UserPrincipal}s built by
 * {@link TestDataFactory#principalFor} from persisted users/roles and passed
 * with the spring-security-test {@code user(...)} post-processor. Plain
 * {@code @WithMockUser} would not work for the allowed case: services call
 * {@code SecurityUtils.currentPrincipal()}, which requires the principal to
 * be a {@code UserPrincipal} and then reads branch scope from it. The
 * denied case never reaches the service — method security throws
 * AccessDeniedException, which GlobalExceptionHandler maps to the 403
 * ACCESS_DENIED envelope.</p>
 */
@SpringBootTest
@ActiveProfiles("test")
@AutoConfigureMockMvc
@Transactional
class PermissionEnforcementTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestDataFactory factory;

    private UserPrincipal readerPrincipal;
    private UserPrincipal noPatientReadPrincipal;

    @BeforeEach
    void setUp() {
        Organization organization = factory.createOrganization();
        Branch branch = factory.createBranch(organization);
        factory.createPatient(organization, branch);

        User reader = factory.createUserWithPermissions(organization, branch, List.of(branch),
                "patient.reader@mederp.test", "ReaderPassw0rd!", Permissions.PATIENT_READ);
        // Authenticated and branch-assigned, but the role deliberately lacks PATIENT_READ.
        User billingOnly = factory.createUserWithPermissions(organization, branch, List.of(branch),
                "billing.only@mederp.test", "BillingPassw0rd!", Permissions.BILLING_READ);

        readerPrincipal = factory.principalFor(reader);
        noPatientReadPrincipal = factory.principalFor(billingOnly);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void withoutAuthorityReturns403Envelope() throws Exception {
        mockMvc.perform(get("/api/v1/patients").with(user(noPatientReadPrincipal)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("ACCESS_DENIED"))
                .andExpect(jsonPath("$.error.message").value("You do not have permission to perform this action"))
                .andExpect(jsonPath("$.timestamp").exists());
    }

    @Test
    void withAuthorityReturns200Envelope() throws Exception {
        mockMvc.perform(get("/api/v1/patients").with(user(readerPrincipal)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.content[0].fullName").exists())
                .andExpect(jsonPath("$.data.totalElements").value(1))
                .andExpect(jsonPath("$.timestamp").exists());
    }

    @Test
    void unauthenticatedReturns401() throws Exception {
        mockMvc.perform(get("/api/v1/patients"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.error.code").value("AUTHENTICATION_FAILED"));
    }
}
