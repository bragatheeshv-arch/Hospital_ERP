package com.medicalerp.appointment;

import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentCreateRequest;
import com.medicalerp.appointment.dto.AppointmentDtos.AppointmentResponse;
import com.medicalerp.appointment.entity.AppointmentStatus;
import com.medicalerp.appointment.service.AppointmentService;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.department.entity.Department;
import com.medicalerp.doctor.entity.Doctor;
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
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * Double-booking guard in {@code AppointmentService.create}: the service
 * re-checks (doctor, date, startTime) against BLOCKING statuses inside the
 * write transaction and throws DOUBLE_BOOKING/CONFLICT before save; the DB
 * unique key uk_appt_doctor_slot is the backstop.
 *
 * <p>Slot dates are a week in the future because create() rejects past
 * slots. Each scenario is its own test method so the rejected booking's
 * rollback-only test transaction is never asked to write again.</p>
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class AppointmentDoubleBookingTest {

    @Autowired
    private AppointmentService appointmentService;

    @Autowired
    private TestDataFactory factory;

    private Branch branch;
    private Department department;
    private Patient patient;
    private Doctor doctor;
    private Doctor otherDoctor;
    private LocalDate date;
    private LocalTime start;

    @BeforeEach
    void setUp() {
        Organization organization = factory.createOrganization();
        branch = factory.createBranch(organization);
        department = factory.createDepartment(branch);
        patient = factory.createPatient(organization, branch);
        doctor = factory.createDoctor(organization, branch, department);
        otherDoctor = factory.createDoctor(organization, branch, department);

        var user = factory.createUserWithPermissions(organization, branch, List.of(branch),
                "appointment.user@mederp.test", "ApptPassw0rd!",
                Permissions.APPOINTMENT_READ, Permissions.APPOINTMENT_WRITE,
                Permissions.PATIENT_READ, Permissions.DOCTOR_READ);
        factory.authenticate(user);

        date = LocalDate.now().plusDays(7);
        start = LocalTime.of(10, 0);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private AppointmentCreateRequest requestFor(Doctor doctor) {
        return new AppointmentCreateRequest(
                branch.getId(), patient.getId(), doctor.getId(), department.getId(),
                date, start, null, "Checkup", null);
    }

    @Test
    void secondBookingSameDoctorDateAndStartIsRejected() {
        AppointmentResponse first = appointmentService.create(requestFor(doctor));
        assertNotNull(first.id());
        assertEquals(AppointmentStatus.SCHEDULED, first.status());
        // endTime omitted in the request -> service defaults to a 30-minute slot.
        assertEquals(start.plusMinutes(30), first.endTime());

        ApiException ex = assertThrows(ApiException.class,
                () -> appointmentService.create(requestFor(doctor)));
        assertEquals(ErrorCode.DOUBLE_BOOKING, ex.getCode());
        assertEquals(HttpStatus.CONFLICT, ex.getStatus());
    }

    @Test
    void sameSlotWithADifferentDoctorIsAllowed() {
        AppointmentResponse first = appointmentService.create(requestFor(doctor));
        AppointmentResponse second = appointmentService.create(requestFor(otherDoctor));

        assertNotNull(first.id());
        assertNotNull(second.id());
        assertThat(second.id()).isNotEqualTo(first.id());
        assertEquals(doctor.getId(), first.doctorId());
        assertEquals(otherDoctor.getId(), second.doctorId());
        assertEquals(AppointmentStatus.SCHEDULED, second.status());
    }
}
