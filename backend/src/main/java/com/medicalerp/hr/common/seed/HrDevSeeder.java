package com.medicalerp.hr.common.seed;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.seed.DevSeedStep;
import com.medicalerp.department.entity.Department;
import com.medicalerp.department.repository.DepartmentRepository;
import com.medicalerp.hr.entity.Attendance;
import com.medicalerp.hr.entity.AttendanceStatus;
import com.medicalerp.hr.entity.Employee;
import com.medicalerp.hr.entity.EmploymentStatus;
import com.medicalerp.hr.entity.LeaveRequest;
import com.medicalerp.hr.entity.LeaveStatus;
import com.medicalerp.hr.entity.LeaveType;
import com.medicalerp.hr.repository.AttendanceRepository;
import com.medicalerp.hr.repository.EmployeeRepository;
import com.medicalerp.hr.repository.LeaveRequestRepository;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserRepository;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;

/**
 * Development HR data: 10 employees per demo branch, five days of attendance
 * for the first six Northside employees, and four leave requests in mixed
 * states. Idempotent — does nothing once any employee exists.
 */
@Component
@Profile("dev")
@Order(70)
public class HrDevSeeder implements DevSeedStep {

    private final EmployeeRepository employeeRepository;
    private final AttendanceRepository attendanceRepository;
    private final LeaveRequestRepository leaveRequestRepository;
    private final OrganizationRepository organizationRepository;
    private final BranchRepository branchRepository;
    private final DepartmentRepository departmentRepository;
    private final UserRepository userRepository;

    public HrDevSeeder(EmployeeRepository employeeRepository,
                       AttendanceRepository attendanceRepository,
                       LeaveRequestRepository leaveRequestRepository,
                       OrganizationRepository organizationRepository,
                       BranchRepository branchRepository,
                       DepartmentRepository departmentRepository,
                       UserRepository userRepository) {
        this.employeeRepository = employeeRepository;
        this.attendanceRepository = attendanceRepository;
        this.leaveRequestRepository = leaveRequestRepository;
        this.organizationRepository = organizationRepository;
        this.branchRepository = branchRepository;
        this.departmentRepository = departmentRepository;
        this.userRepository = userRepository;
    }

    @Override
    public void seed() {
        if (employeeRepository.count() > 0) {
            return;
        }
        Organization organization = organizationRepository.findByCode("MHG").orElse(null);
        if (organization == null) {
            return;
        }
        Branch north = branchRepository.findByOrganizationIdAndCode(organization.getId(), "BR-NORTH").orElse(null);
        Branch east = branchRepository.findByOrganizationIdAndCode(organization.getId(), "BR-EAST").orElse(null);
        if (north == null || east == null) {
            return;
        }

        List<Employee> northEmployees = seedBranch(organization, north, northStaff());
        seedBranch(organization, east, eastStaff());

        seedAttendance(northEmployees);
        seedLeaves(northEmployees);
    }

    private List<Employee> seedBranch(Organization organization, Branch branch, List<Staff> staff) {
        List<Employee> created = new ArrayList<>();
        for (int i = 0; i < staff.size(); i++) {
            Staff person = staff.get(i);
            Department department = departmentRepository
                    .findByBranchIdAndCode(branch.getId(), person.departmentCode())
                    .orElse(null);

            Employee employee = new Employee();
            employee.setOrganization(organization);
            employee.setBranch(branch);
            employee.setEmployeeNumber(String.format("EMP-%s-%04d", branch.getCode(), i + 1));
            employee.setFullName(person.fullName());
            employee.setGender(person.gender());
            employee.setDateOfBirth(person.dateOfBirth());
            employee.setPhone(String.format("+1-555-02%02d", i + 11));
            employee.setEmail(person.email());
            employee.setDepartment(department);
            employee.setDesignation(person.designation());
            employee.setEmploymentStatus(person.status());
            employee.setJoiningDate(person.joiningDate());
            employee.setSalary(person.salary());
            employee.setActive(person.status() != EmploymentStatus.TERMINATED);
            created.add(employeeRepository.save(employee));
        }
        return created;
    }

    /** Five calendar days of attendance for the first six Northside employees. */
    private void seedAttendance(List<Employee> employees) {
        List<Employee> firstSix = employees.stream().limit(6).toList();
        for (int dayOffset = 0; dayOffset < 5; dayOffset++) {
            LocalDate date = LocalDate.now().minusDays(dayOffset);
            for (int index = 0; index < firstSix.size(); index++) {
                Employee employee = firstSix.get(index);
                if (attendanceRepository.existsByEmployeeIdAndAttendanceDate(employee.getId(), date)) {
                    continue;
                }

                Attendance attendance = new Attendance();
                attendance.setOrganization(employee.getOrganization());
                attendance.setBranch(employee.getBranch());
                attendance.setEmployee(employee);
                attendance.setAttendanceDate(date);

                int pattern = (dayOffset + index) % 10;
                switch (pattern) {
                    case 4 -> {
                        attendance.setStatus(AttendanceStatus.ABSENT);
                        attendance.setNotes("Unplanned absence");
                    }
                    case 7 -> {
                        attendance.setStatus(AttendanceStatus.LATE);
                        attendance.setCheckIn(LocalTime.of(9, 47));
                        attendance.setCheckOut(LocalTime.of(17, 30));
                    }
                    case 9 -> {
                        attendance.setStatus(AttendanceStatus.HALF_DAY);
                        attendance.setCheckIn(LocalTime.of(9, 5));
                        attendance.setCheckOut(LocalTime.of(13, 0));
                    }
                    default -> {
                        attendance.setStatus(AttendanceStatus.PRESENT);
                        attendance.setCheckIn(LocalTime.of(9, 0));
                        attendance.setCheckOut(LocalTime.of(17, 30));
                    }
                }
                attendanceRepository.save(attendance);
            }
        }
    }

    /** Four leave requests: pending, approved, rejected and cancelled. */
    private void seedLeaves(List<Employee> employees) {
        if (employees.size() < 4 || leaveRequestRepository.count() > 0) {
            return;
        }
        Long hrUserId = userRepository.findByEmailIgnoreCase("hr@mederp.dev")
                .map(User::getId)
                .orElse(null);
        LocalDate today = LocalDate.now();

        leave(employees.get(0), LeaveType.ANNUAL, today.plusDays(7), today.plusDays(9),
                LeaveStatus.PENDING, "Family trip", null, null, null);
        leave(employees.get(1), LeaveType.SICK, today.minusDays(10), today.minusDays(9),
                LeaveStatus.APPROVED, "Flu recovery", hrUserId,
                Instant.now().minusSeconds(8L * 24 * 3600), "Approved — coverage arranged");
        leave(employees.get(2), LeaveType.UNPAID, today.minusDays(20), today.minusDays(20),
                LeaveStatus.REJECTED, "Personal matters", hrUserId,
                Instant.now().minusSeconds(18L * 24 * 3600), "No coverage available on that date");
        leave(employees.get(3), LeaveType.ANNUAL, today.plusDays(14), today.plusDays(16),
                LeaveStatus.CANCELLED, "Wedding travel", null, null, "Cancelled by employee");
    }

    private void leave(Employee employee, LeaveType type, LocalDate start, LocalDate end,
                       LeaveStatus status, String reason, Long decidedBy, Instant decidedAt,
                       String decisionNote) {
        LeaveRequest leave = new LeaveRequest();
        leave.setOrganization(employee.getOrganization());
        leave.setBranch(employee.getBranch());
        leave.setEmployee(employee);
        leave.setLeaveType(type);
        leave.setStartDate(start);
        leave.setEndDate(end);
        leave.setDays((int) (end.toEpochDay() - start.toEpochDay()) + 1);
        leave.setReason(reason);
        leave.setStatus(status);
        leave.setDecidedBy(decidedBy);
        leave.setDecidedAt(decidedAt);
        leave.setDecisionNote(decisionNote);
        leaveRequestRepository.save(leave);
    }

    private List<Staff> northStaff() {
        return List.of(
                new Staff("Dr. Alicia Moreau", "FEMALE", LocalDate.of(1981, 4, 18),
                        "alicia.moreau@meridianhealth.example", "GENERAL", "General Practitioner",
                        EmploymentStatus.ACTIVE, LocalDate.of(2018, 3, 12), money("145000.00")),
                new Staff("Priya Raman", "FEMALE", LocalDate.of(1990, 11, 2),
                        "priya.raman@meridianhealth.example", "GENERAL", "Registered Nurse",
                        EmploymentStatus.ACTIVE, LocalDate.of(2019, 7, 1), money("78000.00")),
                new Staff("Daniel Okafor", "MALE", LocalDate.of(1993, 6, 25),
                        "daniel.okafor@meridianhealth.example", "LAB", "Laboratory Technician",
                        EmploymentStatus.ACTIVE, LocalDate.of(2020, 1, 20), money("52000.00")),
                new Staff("Helena Voss", "FEMALE", LocalDate.of(1986, 2, 9),
                        "helena.voss@meridianhealth.example", "PHARMACY", "Pharmacist",
                        EmploymentStatus.ACTIVE, LocalDate.of(2019, 11, 4), money("96000.00")),
                new Staff("Marcus Bell", "MALE", LocalDate.of(1995, 9, 30),
                        "marcus.bell@meridianhealth.example", "BILLING", "Billing Officer",
                        EmploymentStatus.ACTIVE, LocalDate.of(2021, 5, 17), money("48000.00")),
                new Staff("Sofia Marchetti", "FEMALE", LocalDate.of(1988, 7, 14),
                        "sofia.marchetti@meridianhealth.example", "HR", "HR Coordinator",
                        EmploymentStatus.ON_LEAVE, LocalDate.of(2020, 9, 14), money("55000.00")),
                new Staff("Tomas Lindgren", "MALE", LocalDate.of(1997, 1, 8),
                        "tomas.lindgren@meridianhealth.example", "ADMIN", "Administrative Assistant",
                        EmploymentStatus.ACTIVE, LocalDate.of(2022, 2, 28), money("42000.00")),
                new Staff("Grace Adeyemi", "FEMALE", LocalDate.of(1992, 12, 19),
                        "grace.adeyemi@meridianhealth.example", "INVENTORY", "Inventory Clerk",
                        EmploymentStatus.ACTIVE, LocalDate.of(2021, 8, 9), money("45000.00")),
                new Staff("Victor Nakamura", "MALE", LocalDate.of(1998, 5, 27),
                        "victor.nakamura@meridianhealth.example", "GENERAL", "Receptionist",
                        EmploymentStatus.ACTIVE, LocalDate.of(2022, 10, 3), money("38000.00")),
                new Staff("Elena Petrova", "FEMALE", LocalDate.of(1979, 10, 11),
                        "elena.petrova@meridianhealth.example", "ADMIN", "Operations Supervisor",
                        EmploymentStatus.SUSPENDED, LocalDate.of(2017, 6, 19), money("67000.00"))
        );
    }

    private List<Staff> eastStaff() {
        return List.of(
                new Staff("Dr. Samuel Ortiz", "MALE", LocalDate.of(1977, 8, 23),
                        "samuel.ortiz@meridianhealth.example", "GENERAL", "General Practitioner",
                        EmploymentStatus.ACTIVE, LocalDate.of(2017, 9, 11), money("150000.00")),
                new Staff("Amara Nwosu", "FEMALE", LocalDate.of(1991, 3, 5),
                        "amara.nwosu@meridianhealth.example", "GENERAL", "Registered Nurse",
                        EmploymentStatus.ACTIVE, LocalDate.of(2020, 4, 6), money("76000.00")),
                new Staff("Kenji Watanabe", "MALE", LocalDate.of(1984, 12, 16),
                        "kenji.watanabe@meridianhealth.example", "LAB", "Laboratory Supervisor",
                        EmploymentStatus.ACTIVE, LocalDate.of(2019, 2, 18), money("68000.00")),
                new Staff("Lucia Ferreira", "FEMALE", LocalDate.of(1989, 6, 29),
                        "lucia.ferreira@meridianhealth.example", "PHARMACY", "Pharmacist",
                        EmploymentStatus.ACTIVE, LocalDate.of(2021, 1, 25), money("94000.00")),
                new Staff("Omar Haddad", "MALE", LocalDate.of(1994, 10, 7),
                        "omar.haddad@meridianhealth.example", "BILLING", "Billing Officer",
                        EmploymentStatus.ACTIVE, LocalDate.of(2022, 6, 13), money("47000.00")),
                new Staff("Ruth Andersen", "FEMALE", LocalDate.of(1987, 2, 21),
                        "ruth.andersen@meridianhealth.example", "HR", "HR Coordinator",
                        EmploymentStatus.ACTIVE, LocalDate.of(2021, 3, 22), money("54000.00")),
                new Staff("Pablo Herrera", "MALE", LocalDate.of(1996, 7, 3),
                        "pablo.herrera@meridianhealth.example", "ADMIN", "Facilities Coordinator",
                        EmploymentStatus.ACTIVE, LocalDate.of(2023, 1, 9), money("41000.00")),
                new Staff("Mei Lin", "FEMALE", LocalDate.of(1993, 4, 12),
                        "mei.lin@meridianhealth.example", "INVENTORY", "Inventory Clerk",
                        EmploymentStatus.ON_LEAVE, LocalDate.of(2022, 3, 14), money("44000.00")),
                new Staff("Farah Siddiqui", "FEMALE", LocalDate.of(1999, 1, 31),
                        "farah.siddiqui@meridianhealth.example", "GENERAL", "Receptionist",
                        EmploymentStatus.ACTIVE, LocalDate.of(2023, 5, 2), money("37000.00")),
                new Staff("Adrian Kowalski", "MALE", LocalDate.of(1982, 11, 24),
                        "adrian.kowalski@meridianhealth.example", "ADMIN", "Operations Supervisor",
                        EmploymentStatus.ACTIVE, LocalDate.of(2018, 12, 3), money("66000.00"))
        );
    }

    private static BigDecimal money(String value) {
        return new BigDecimal(value);
    }

    private record Staff(String fullName, String gender, LocalDate dateOfBirth, String email,
                         String departmentCode, String designation, EmploymentStatus status,
                         LocalDate joiningDate, BigDecimal salary) {}
}
