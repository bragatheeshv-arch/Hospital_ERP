package com.medicalerp.support;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.department.entity.Department;
import com.medicalerp.department.repository.DepartmentRepository;
import com.medicalerp.doctor.entity.Doctor;
import com.medicalerp.doctor.repository.DoctorRepository;
import com.medicalerp.laboratory.entity.LabTest;
import com.medicalerp.laboratory.repository.LabTestRepository;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.patient.entity.Patient;
import com.medicalerp.patient.repository.PatientRepository;
import com.medicalerp.role.entity.Permission;
import com.medicalerp.role.entity.Role;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.role.repository.PermissionRepository;
import com.medicalerp.role.repository.RoleRepository;
import com.medicalerp.security.UserPrincipal;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.entity.UserBranchAssignment;
import com.medicalerp.user.repository.UserBranchAssignmentRepository;
import com.medicalerp.user.repository.UserRepository;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Persists tenancy / identity / clinical fixtures through the real
 * repositories so tests exercise the same JPA mappings as production.
 *
 * <p>Every generated code (org, branch, department, patient number, lab
 * test, ad-hoc role) carries a sequence suffix, so fixtures created inside
 * one test method never collide — even though test transactions roll back
 * between methods. Callers supply e-mails explicitly because they are the
 * login identity under test.</p>
 *
 * <p>Branch access in this codebase comes from {@link UserBranchAssignment}
 * rows (plus the home branch), never from a role alone, except
 * {@code SUPER_ADMIN} which {@link UserPrincipal#canAccessBranch} lets
 * through everywhere. Use {@link #assignBranch} / {@link #createUserWithPermissions}
 * to grant access and {@link #principalFor}/{@link #authenticate} to build
 * the principal services actually read via {@code SecurityUtils}.</p>
 */
@Component
public class TestDataFactory {

    private final OrganizationRepository organizationRepository;
    private final BranchRepository branchRepository;
    private final DepartmentRepository departmentRepository;
    private final RoleRepository roleRepository;
    private final PermissionRepository permissionRepository;
    private final UserRepository userRepository;
    private final UserBranchAssignmentRepository assignmentRepository;
    private final PatientRepository patientRepository;
    private final DoctorRepository doctorRepository;
    private final LabTestRepository labTestRepository;
    private final PasswordEncoder passwordEncoder;

    private final AtomicInteger sequence = new AtomicInteger();

    public TestDataFactory(OrganizationRepository organizationRepository,
                           BranchRepository branchRepository,
                           DepartmentRepository departmentRepository,
                           RoleRepository roleRepository,
                           PermissionRepository permissionRepository,
                           UserRepository userRepository,
                           UserBranchAssignmentRepository assignmentRepository,
                           PatientRepository patientRepository,
                           DoctorRepository doctorRepository,
                           LabTestRepository labTestRepository,
                           PasswordEncoder passwordEncoder) {
        this.organizationRepository = organizationRepository;
        this.branchRepository = branchRepository;
        this.departmentRepository = departmentRepository;
        this.roleRepository = roleRepository;
        this.permissionRepository = permissionRepository;
        this.userRepository = userRepository;
        this.assignmentRepository = assignmentRepository;
        this.patientRepository = patientRepository;
        this.doctorRepository = doctorRepository;
        this.labTestRepository = labTestRepository;
        this.passwordEncoder = passwordEncoder;
    }

    private int next() {
        return sequence.incrementAndGet();
    }

    // ---- organization / branch / department -------------------------------

    public Organization createOrganization() {
        int n = next();
        Organization organization = new Organization();
        organization.setName("Test Organization " + n);
        organization.setCode("TESTORG" + n);
        organization.setLegalName("Test Organization " + n + " LLC");
        organization.setCurrency("USD");
        organization.setTimezone("UTC");
        organization.setActive(true);
        return organizationRepository.save(organization);
    }

    public Branch createBranch(Organization organization) {
        return createBranch(organization, "TBR" + next());
    }

    public Branch createBranch(Organization organization, String code) {
        Branch branch = new Branch();
        branch.setOrganization(organization);
        branch.setName("Test Branch " + code);
        branch.setCode(code);
        branch.setAddress("1 Test Street");
        branch.setCity("Testville");
        branch.setTimezone("UTC");
        branch.setActive(true);
        return branchRepository.save(branch);
    }

    public Department createDepartment(Branch branch) {
        return createDepartment(branch, "TDEPT" + next());
    }

    public Department createDepartment(Branch branch, String code) {
        Department department = new Department();
        department.setBranch(branch);
        department.setName("Test Department " + code);
        department.setCode(code);
        department.setKind("CLINICAL");
        department.setActive(true);
        return departmentRepository.save(department);
    }

    // ---- roles / permissions / users ---------------------------------------

    /** Find-or-create a role by code, creating any missing permission rows it names. */
    public Role createRole(String code, String... permissionCodes) {
        return roleRepository.findByCode(code).orElseGet(() -> {
            Set<Permission> permissions = new LinkedHashSet<>();
            for (String permissionCode : permissionCodes) {
                permissions.add(permissionRepository.findByCode(permissionCode)
                        .orElseGet(() -> permissionRepository.save(
                                new Permission(permissionCode, "TEST", permissionCode))));
            }
            Role role = new Role();
            role.setCode(code);
            role.setName(code);
            role.setDescription("Test role " + code);
            role.setSystemRole(false);
            role.setPermissions(permissions);
            return roleRepository.save(role);
        });
    }

    public User createUser(Organization organization, Branch homeBranch, Role role,
                           String email, String rawPassword) {
        return createUser(organization, homeBranch, role, email, rawPassword, true);
    }

    public User createUser(Organization organization, Branch homeBranch, Role role,
                           String email, String rawPassword, boolean enabled) {
        User user = new User();
        user.setOrganization(organization);
        user.setHomeBranch(homeBranch);
        user.setEmail(email.toLowerCase(Locale.ROOT));
        user.setFullName("Test User " + email);
        user.setPasswordHash(passwordEncoder.encode(rawPassword));
        user.setEnabled(enabled);
        user.setFailedLoginAttempts(0);
        user.setMustChangePassword(false);
        user.setRoles(new LinkedHashSet<>(Set.of(role)));
        return userRepository.save(user);
    }

    /**
     * A user whose ad-hoc role carries exactly the given permissions, with
     * branch assignments to each supplied branch (branch isolation is
     * assignment-driven, so a role alone grants no branch access).
     */
    public User createUserWithPermissions(Organization organization, Branch homeBranch,
                                          Collection<Branch> branches, String email,
                                          String rawPassword, String... permissionCodes) {
        Role role = createRole("TESTROLE" + next(), permissionCodes);
        User user = createUser(organization, homeBranch, role, email, rawPassword, true);
        for (Branch branch : branches) {
            assignBranch(user, branch);
        }
        return user;
    }

    /** Platform super admin: SUPER_ADMIN role, no home branch, no assignments (bypass is role-driven). */
    public User createSuperAdmin(Organization organization, String email, String rawPassword) {
        Role superAdmin = createRole(RoleCodes.SUPER_ADMIN);
        return createUser(organization, null, superAdmin, email, rawPassword, true);
    }

    public UserBranchAssignment assignBranch(User user, Branch branch) {
        if (assignmentRepository.existsByUserIdAndBranchId(user.getId(), branch.getId())) {
            return assignmentRepository.findByUserId(user.getId()).stream()
                    .filter(a -> a.getBranch().getId().equals(branch.getId()))
                    .findFirst()
                    .orElseThrow();
        }
        UserBranchAssignment assignment = new UserBranchAssignment();
        assignment.setUser(user);
        assignment.setBranch(branch);
        assignment.setAssignmentRole("TEST");
        assignment.setActive(true);
        return assignmentRepository.save(assignment);
    }

    // ---- clinical fixtures --------------------------------------------------

    public Patient createPatient(Organization organization, Branch branch) {
        return createPatient(organization, branch, "Test Patient " + next());
    }

    public Patient createPatient(Organization organization, Branch branch, String fullName) {
        Patient patient = new Patient();
        patient.setOrganization(organization);
        patient.setBranch(branch);
        patient.setPatientNumber(String.format(Locale.ROOT, "P-TEST-%06d", next()));
        patient.setFullName(fullName);
        patient.setPhone("+1-555-0100");
        patient.setActive(true);
        return patientRepository.save(patient);
    }

    public Doctor createDoctor(Organization organization, Branch branch, Department department) {
        Doctor doctor = new Doctor();
        doctor.setOrganization(organization);
        doctor.setBranch(branch);
        doctor.setDepartment(department);
        doctor.setFullName("Dr Test " + next());
        doctor.setSpecialization("General Practice");
        doctor.setConsultationFee(new BigDecimal("50.00"));
        doctor.setEmploymentStatus("ACTIVE");
        doctor.setAvailable(true);
        return doctorRepository.save(doctor);
    }

    public LabTest createLabTest(Organization organization, Branch branch) {
        LabTest test = new LabTest();
        test.setOrganization(organization);
        test.setBranch(branch);
        test.setCode("LABTEST" + next());
        test.setName("Test Analyte");
        test.setCategory("CHEMISTRY");
        test.setUnit("mmol/L");
        test.setReferenceRange("3.5-5.0");
        test.setPrice(new BigDecimal("25.00"));
        test.setActive(true);
        return labTestRepository.save(test);
    }

    // ---- security context ---------------------------------------------------

    /** Principal exactly as AppUserDetailsService would build it from persisted assignments. */
    public UserPrincipal principalFor(User user) {
        return new UserPrincipal(user, assignmentRepository.findAllActiveByUserId(user.getId()));
    }

    /** Installs {@link #principalFor(User)} in the SecurityContext so SecurityUtils works. */
    public UserPrincipal authenticate(User user) {
        UserPrincipal principal = principalFor(user);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities()));
        return principal;
    }

    public static void clearAuthentication() {
        SecurityContextHolder.clearContext();
    }
}
