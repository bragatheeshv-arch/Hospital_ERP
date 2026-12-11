package com.medicalerp.laboratory;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.doctor.entity.Doctor;
import com.medicalerp.laboratory.dto.LabDtos;
import com.medicalerp.laboratory.entity.LabItemFlag;
import com.medicalerp.laboratory.entity.LabStatus;
import com.medicalerp.laboratory.entity.LabTest;
import com.medicalerp.laboratory.service.LabRequestService;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.patient.entity.Patient;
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

import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * LabRequestService state machine (there is no generic status endpoint —
 * each transition is its own method with its own guard):
 *
 * <pre>
 * REQUESTED -collectSample-> SAMPLE_COLLECTED -enterResults-> PROCESSING
 * PROCESSING -complete-> COMPLETED -verify-> VERIFIED -release-> RELEASED
 * </pre>
 *
 * <p>Every invalid jump throws {@code ApiException.badRequest}
 * ("Invalid lab status transition X -> Y"). {@code verify} additionally
 * requires the LAB_VERIFY permission and {@code release} LAB_RELEASE —
 * the principal here carries both, so rejections below are purely the
 * state guard. Each rejection is the last operation of its test method.</p>
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class LabStateMachineTest {

    @Autowired
    private LabRequestService labRequestService;

    @Autowired
    private TestDataFactory factory;

    private Branch branch;
    private Patient patient;
    private Doctor doctor;
    private LabTest labTest;
    private User user;

    @BeforeEach
    void setUp() {
        Organization organization = factory.createOrganization();
        branch = factory.createBranch(organization);
        var department = factory.createDepartment(branch);
        patient = factory.createPatient(organization, branch);
        doctor = factory.createDoctor(organization, branch, department);
        labTest = factory.createLabTest(organization, branch);

        // LAB_MANAGER-like permissions, deliberately NOT the LAB_TECHNICIAN
        // role: a technician-only principal is scope-restricted to requests
        // assigned to them (assertTechnicianScope), which would muddy the
        // state-machine assertions.
        user = factory.createUserWithPermissions(organization, branch, List.of(branch),
                "lab.manager@mederp.test", "LabPassw0rd!",
                Permissions.LAB_READ, Permissions.LAB_WRITE,
                Permissions.LAB_VERIFY, Permissions.LAB_RELEASE,
                Permissions.PATIENT_READ);
        factory.authenticate(user);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private LabDtos.LabRequestDto createRequest(LabTest... tests) {
        List<Long> testIds = Arrays.stream(tests).map(LabTest::getId).toList();
        return labRequestService.create(new LabDtos.LabRequestCreateRequest(
                branch.getId(), patient.getId(), doctor.getId(), null, testIds, null));
    }

    private LabDtos.LabResultsRequest resultsFor(LabDtos.LabRequestDto request, String value) {
        return new LabDtos.LabResultsRequest(request.items().stream()
                .map(item -> new LabDtos.LabResultLineRequest(
                        item.id(), value, "mmol/L", null, LabItemFlag.NORMAL))
                .toList());
    }

    @Test
    void releaseFromRequestedIsRejected() {
        LabDtos.LabRequestDto created = createRequest(labTest);
        assertEquals(LabStatus.REQUESTED, created.status());

        ApiException ex = assertThrows(ApiException.class,
                () -> labRequestService.release(created.id()));
        assertEquals(ErrorCode.BUSINESS_RULE_VIOLATION, ex.getCode());
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatus());
        assertThat(ex.getMessage()).contains("Invalid lab status transition REQUESTED -> RELEASED");
    }

    @Test
    void verifyRequiresCompleted() {
        LabDtos.LabRequestDto created = createRequest(labTest);
        LabDtos.LabRequestDto collected = labRequestService.collectSample(created.id());
        assertEquals(LabStatus.SAMPLE_COLLECTED, collected.status());
        assertNotNull(collected.sampleCollectedAt());

        ApiException ex = assertThrows(ApiException.class,
                () -> labRequestService.verify(created.id()));
        assertEquals(ErrorCode.BUSINESS_RULE_VIOLATION, ex.getCode());
        assertThat(ex.getMessage()).contains("Invalid lab status transition SAMPLE_COLLECTED -> VERIFIED");
    }

    @Test
    void completeWithMissingResultsIsRejected() {
        LabTest secondTest = factory.createLabTest(labTest.getOrganization(), branch);
        LabDtos.LabRequestDto created = createRequest(labTest, secondTest);
        labRequestService.collectSample(created.id());

        // Enter a result for only the first item: PROCESSING with one item blank.
        LabDtos.LabRequestItemDto firstItem = created.items().get(0);
        LabDtos.LabRequestDto processing = labRequestService.enterResults(created.id(),
                new LabDtos.LabResultsRequest(List.of(new LabDtos.LabResultLineRequest(
                        firstItem.id(), "5.4", "mmol/L", null, LabItemFlag.NORMAL))));
        assertEquals(LabStatus.PROCESSING, processing.status());

        ApiException ex = assertThrows(ApiException.class,
                () -> labRequestService.complete(created.id()));
        assertEquals(ErrorCode.BUSINESS_RULE_VIOLATION, ex.getCode());
        assertThat(ex.getMessage()).contains("still have no result");
    }

    @Test
    void happyPathStampsEveryTransitionField() {
        LabDtos.LabRequestDto created = createRequest(labTest);
        assertEquals(LabStatus.REQUESTED, created.status());
        assertNotNull(created.requestedAt());
        assertThat(created.items()).hasSize(1);

        LabDtos.LabRequestDto collected = labRequestService.collectSample(created.id());
        LabDtos.LabRequestDto processing = labRequestService.enterResults(
                collected.id(), resultsFor(collected, "5.4"));
        assertEquals(LabStatus.PROCESSING, processing.status());
        assertThat(processing.items().get(0).resultValue()).isEqualTo("5.4");
        assertEquals(LabStatus.COMPLETED, processing.items().get(0).status());
        assertEquals(user.getId(), processing.items().get(0).resultEnteredBy());
        assertNotNull(processing.items().get(0).resultEnteredAt());

        LabDtos.LabRequestDto completed = labRequestService.complete(created.id());
        assertEquals(LabStatus.COMPLETED, completed.status());
        assertNotNull(completed.completedAt());

        LabDtos.LabRequestDto verified = labRequestService.verify(created.id());
        assertEquals(LabStatus.VERIFIED, verified.status());
        assertNotNull(verified.verifiedAt());
        assertEquals(user.getId(), verified.verifiedBy());

        LabDtos.LabRequestDto released = labRequestService.release(created.id());
        assertEquals(LabStatus.RELEASED, released.status());
        assertNotNull(released.releasedAt());
        assertEquals(user.getId(), released.releasedBy());
        assertNotNull(released.sampleCollectedAt());
        assertNotNull(released.verifiedAt());
    }
}
