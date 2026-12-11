package com.medicalerp.common.seed;

import com.medicalerp.appointment.entity.Appointment;
import com.medicalerp.appointment.entity.AppointmentStatus;
import com.medicalerp.appointment.repository.AppointmentRepository;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.department.entity.Department;
import com.medicalerp.department.repository.DepartmentRepository;
import com.medicalerp.doctor.entity.Doctor;
import com.medicalerp.doctor.repository.DoctorRepository;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.patient.entity.Patient;
import com.medicalerp.patient.entity.PatientIdentifier;
import com.medicalerp.patient.repository.PatientIdentifierRepository;
import com.medicalerp.patient.repository.PatientRepository;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserRepository;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Development clinical data: patients, their doctors and a mixed appointment
 * board for every branch. Runs after the core tenancy seed (@Order 20) and is
 * idempotent — an existing patient registry skips the whole step.
 */
@Component
@Profile("dev")
@Order(20)
public class ClinicalDevSeeder implements DevSeedStep {

    private static final int SLOT_MINUTES = 30;

    private static final String[] BRANCH_CODES = {"BR-NORTH", "BR-EAST", "BR-WEST"};

    private static final String[][] PATIENT_NAMES = {
            {"Amelia Hart", "Noah Winslow", "Priya Raghavan", "Marcus Delgado", "Elena Whitfield", "Tobias Ferrer"},
            {"Hannah Okafor", "Liam Brennan", "Sofia Ivanova", "Devon Marsh", "Clara Benitez", "Ravi Chandra"},
            {"Grace Lindholm", "Ethan Carver", "Maya Solberg", "Julian Reyes", "Ingrid Toma", "Owen Blackwood"}
    };

    private static final String[][] DOCTOR_NAMES = {
            {"Dr. Priya Nair", "Dr. Victor Halloran"},
            {"Dr. Samuel Ortiz", "Dr. Aisha Bello"},
            {"Dr. Lena Moreau", "Dr. Daniel Osei"}
    };

    private static final String[] DOCTOR_SPECIALIZATIONS = {"General Medicine", "Internal Medicine"};
    private static final String[] DOCTOR_QUALIFICATIONS = {"MBBS, MD", "MBBS, MD (Internal Medicine)"};
    private static final BigDecimal[] DOCTOR_FEES = {new BigDecimal("120.00"), new BigDecimal("150.00")};
    private static final String[] BLOOD_GROUPS = {"A+", "O+", "B-", "AB+", "O-", "A-"};
    private static final String[] GENDERS = {"FEMALE", "MALE", "FEMALE", "MALE", "FEMALE", "OTHER"};

    private static final List<ApptPlan> APPOINTMENT_PLAN = List.of(
            new ApptPlan(0, 0, 9, 0, 0, AppointmentStatus.COMPLETED, "Routine checkup"),
            new ApptPlan(0, 0, 9, 30, 1, AppointmentStatus.CHECKED_IN, "Blood pressure review"),
            new ApptPlan(0, 1, 10, 0, 2, AppointmentStatus.IN_PROGRESS, "Follow-up consultation"),
            new ApptPlan(0, 1, 10, 30, 3, AppointmentStatus.SCHEDULED, "New patient assessment"),
            new ApptPlan(1, 0, 9, 0, 4, AppointmentStatus.CONFIRMED, "Diabetes review"),
            new ApptPlan(1, 1, 11, 0, 5, AppointmentStatus.SCHEDULED, "Respiratory complaint"),
            new ApptPlan(1, 0, 14, 0, 0, AppointmentStatus.CANCELLED, "Insurance paperwork incomplete"),
            new ApptPlan(7, 0, 9, 30, 1, AppointmentStatus.CONFIRMED, "Post-treatment review"),
            new ApptPlan(7, 1, 10, 0, 2, AppointmentStatus.SCHEDULED, "Annual physical"),
            new ApptPlan(7, 0, 11, 0, 3, AppointmentStatus.NO_SHOW, "Missed follow-up")
    );

    private final OrganizationRepository organizationRepository;
    private final BranchRepository branchRepository;
    private final DepartmentRepository departmentRepository;
    private final UserRepository userRepository;
    private final PatientRepository patientRepository;
    private final PatientIdentifierRepository identifierRepository;
    private final DoctorRepository doctorRepository;
    private final AppointmentRepository appointmentRepository;

    public ClinicalDevSeeder(OrganizationRepository organizationRepository,
                             BranchRepository branchRepository,
                             DepartmentRepository departmentRepository,
                             UserRepository userRepository,
                             PatientRepository patientRepository,
                             PatientIdentifierRepository identifierRepository,
                             DoctorRepository doctorRepository,
                             AppointmentRepository appointmentRepository) {
        this.organizationRepository = organizationRepository;
        this.branchRepository = branchRepository;
        this.departmentRepository = departmentRepository;
        this.userRepository = userRepository;
        this.patientRepository = patientRepository;
        this.identifierRepository = identifierRepository;
        this.doctorRepository = doctorRepository;
        this.appointmentRepository = appointmentRepository;
    }

    @Override
    public void seed() {
        if (patientRepository.count() > 0) {
            return;
        }
        Organization organization = organizationRepository.findByCode("MHG").orElse(null);
        if (organization == null) {
            return;
        }

        LocalDate today = LocalDate.now();
        Long receptionUserId = userRepository.findByEmailIgnoreCase("reception@mederp.dev")
                .map(User::getId)
                .orElse(null);
        boolean appointmentsNeeded = appointmentRepository.count() == 0;

        for (int branchIndex = 0; branchIndex < BRANCH_CODES.length; branchIndex++) {
            String branchCode = BRANCH_CODES[branchIndex];
            Branch branch = branchRepository
                    .findByOrganizationIdAndCode(organization.getId(), branchCode)
                    .orElse(null);
            if (branch == null) {
                continue;
            }
            Department general = departmentRepository
                    .findByBranchIdAndCode(branch.getId(), "GENERAL")
                    .orElse(null);
            if (general == null) {
                continue;
            }

            List<Doctor> doctors = seedDoctors(branch, general, branchIndex);
            List<Patient> patients = seedPatients(organization, branch, branchIndex, branchCode);
            if (appointmentsNeeded && patients.size() >= 6) {
                seedAppointments(organization, branch, doctors, patients, today, receptionUserId);
            }
        }
    }

    private List<Doctor> seedDoctors(Branch branch, Department general, int branchIndex) {
        User linked = null;
        if (branchIndex == 0) {
            linked = matchingUser(branch, "doctor@mederp.dev");
        } else if (branchIndex == 1) {
            linked = matchingUser(branch, "doctor.east@mederp.dev");
        }

        List<Doctor> doctors = new ArrayList<>();
        for (int i = 0; i < DOCTOR_NAMES[branchIndex].length; i++) {
            User user = i == 0 ? linked : null;
            String email = user != null ? user.getEmail()
                    : "doctor." + BRANCH_CODES[branchIndex].toLowerCase(Locale.ROOT).replace("-", "")
                    + "." + (i + 1) + "@meridianhealth.example";
            doctors.add(doctor(branch, general, user, DOCTOR_NAMES[branchIndex][i],
                    DOCTOR_SPECIALIZATIONS[i], DOCTOR_QUALIFICATIONS[i], DOCTOR_FEES[i], email));
        }
        return doctors;
    }

    private List<Patient> seedPatients(Organization organization, Branch branch, int branchIndex,
                                       String branchCode) {
        List<Patient> patients = new ArrayList<>();
        String[] names = PATIENT_NAMES[branchIndex];
        for (int i = 0; i < names.length; i++) {
            Patient patient = new Patient();
            patient.setOrganization(organization);
            patient.setBranch(branch);
            patient.setPatientNumber(String.format("P-%s-%06d", branchCode, i + 1));
            patient.setFullName(names[i]);
            patient.setDateOfBirth(LocalDate.of(1960 + ((i * 7 + branchIndex * 5) % 45),
                    ((i * 3 + branchIndex) % 12) + 1,
                    ((i * 11) % 27) + 1));
            patient.setGender(GENDERS[i % GENDERS.length]);
            patient.setPhone(String.format("+1-555-%04d", 2100 + branchIndex * 100 + i));
            patient.setEmail("patient." + branchCode.toLowerCase(Locale.ROOT).replace("-", "")
                    + "." + (i + 1) + "@meridianhealth.example");
            patient.setAddress((100 + i) + " " + street(branchIndex) + ", Springfield, IL");
            patient.setEmergencyContactName("Emergency contact for " + names[i]);
            patient.setEmergencyContactPhone(String.format("+1-555-%04d", 3100 + branchIndex * 100 + i));
            patient.setBloodGroup(BLOOD_GROUPS[i % BLOOD_GROUPS.length]);
            patient.setAllergies(i == 2 ? "Penicillin" : null);
            patient.setActive(true);
            patient = patientRepository.save(patient);
            patients.add(patient);
            identifier(patient, "NATIONAL_ID", "NID-" + branchCode + "-" + String.format("%04d", i + 1));
        }
        return patients;
    }

    private void seedAppointments(Organization organization, Branch branch, List<Doctor> doctors,
                                  List<Patient> patients, LocalDate today, Long receptionUserId) {
        for (ApptPlan plan : APPOINTMENT_PLAN) {
            Doctor doctor = doctors.get(plan.doctorIndex() % doctors.size());
            Appointment appointment = new Appointment();
            appointment.setOrganization(organization);
            appointment.setBranch(branch);
            appointment.setPatient(patients.get(plan.patientIndex() % patients.size()));
            appointment.setDoctor(doctor);
            appointment.setDepartment(doctor.getDepartment());
            appointment.setAppointmentDate(today.plusDays(plan.dayOffset()));
            appointment.setStartTime(LocalTime.of(plan.hour(), plan.minute()));
            appointment.setEndTime(appointment.getStartTime().plusMinutes(SLOT_MINUTES));
            appointment.setStatus(plan.status());
            appointment.setReason(plan.reason());
            appointment.setCreatedBy(receptionUserId);
            appointmentRepository.save(appointment);
        }
    }

    private Doctor doctor(Branch branch, Department department, User user, String fullName,
                          String specialization, String qualification, BigDecimal fee, String email) {
        return doctorRepository.findByBranchIdAndFullName(branch.getId(), fullName).orElseGet(() -> {
            Doctor doctor = new Doctor();
            doctor.setOrganization(branch.getOrganization());
            doctor.setBranch(branch);
            doctor.setDepartment(department);
            doctor.setUser(user);
            doctor.setFullName(fullName);
            doctor.setSpecialization(specialization);
            doctor.setQualification(qualification);
            doctor.setContactNumber("+1-555-0170");
            doctor.setEmail(email);
            doctor.setConsultationFee(fee);
            doctor.setEmploymentStatus("ACTIVE");
            doctor.setAvailable(true);
            return doctorRepository.save(doctor);
        });
    }

    private void identifier(Patient patient, String type, String value) {
        if (identifierRepository.existsByBranchIdAndIdentifierTypeAndIdentifierValue(
                patient.getBranch().getId(), type, value)) {
            return;
        }
        PatientIdentifier identifier = new PatientIdentifier();
        identifier.setPatient(patient);
        identifier.setBranch(patient.getBranch());
        identifier.setIdentifierType(type);
        identifier.setIdentifierValue(value);
        identifierRepository.save(identifier);
    }

    private User matchingUser(Branch branch, String email) {
        return userRepository.findByEmailIgnoreCase(email)
                .filter(user -> user.getHomeBranch() != null
                        && user.getHomeBranch().getId().equals(branch.getId()))
                .orElse(null);
    }

    private static String street(int branchIndex) {
        return switch (branchIndex) {
            case 0 -> "North Avenue";
            case 1 -> "East Road";
            default -> "West Boulevard";
        };
    }

    private record ApptPlan(int dayOffset, int doctorIndex, int hour, int minute,
                            int patientIndex, AppointmentStatus status, String reason) {}
}
