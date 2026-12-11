package com.medicalerp.common.seed;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.department.entity.Department;
import com.medicalerp.department.repository.DepartmentRepository;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.role.entity.Permission;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.role.entity.Role;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.role.repository.PermissionRepository;
import com.medicalerp.role.repository.RoleRepository;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.entity.UserBranchAssignment;
import com.medicalerp.user.repository.UserBranchAssignmentRepository;
import com.medicalerp.user.repository.UserRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.annotation.Order;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Development seed for tenancy, RBAC and demo users. Idempotent: it only
 * creates rows that are absent, so restarts never duplicate or reset data.
 * Runs only when the dev profile loads DevSeedRunner.
 */
@Component
@Order(10)
public class CoreDevSeeder implements DevSeedStep {

    private final OrganizationRepository organizationRepository;
    private final BranchRepository branchRepository;
    private final DepartmentRepository departmentRepository;
    private final PermissionRepository permissionRepository;
    private final RoleRepository roleRepository;
    private final UserRepository userRepository;
    private final UserBranchAssignmentRepository assignmentRepository;
    private final PasswordEncoder passwordEncoder;
    private final String defaultPassword;

    public CoreDevSeeder(OrganizationRepository organizationRepository,
                         BranchRepository branchRepository,
                         DepartmentRepository departmentRepository,
                         PermissionRepository permissionRepository,
                         RoleRepository roleRepository,
                         UserRepository userRepository,
                         UserBranchAssignmentRepository assignmentRepository,
                         PasswordEncoder passwordEncoder,
                         @Value("${app.seed.default-password}") String defaultPassword) {
        this.organizationRepository = organizationRepository;
        this.branchRepository = branchRepository;
        this.departmentRepository = departmentRepository;
        this.permissionRepository = permissionRepository;
        this.roleRepository = roleRepository;
        this.userRepository = userRepository;
        this.assignmentRepository = assignmentRepository;
        this.passwordEncoder = passwordEncoder;
        this.defaultPassword = defaultPassword;
    }

    @Override
    public void seed() {
        if (userRepository.count() > 0) {
            return; // already seeded
        }

        Map<String, Permission> permissions = seedPermissions();

        Organization org = new Organization();
        org.setName("Meridian Health Group");
        org.setCode("MHG");
        org.setLegalName("Meridian Health Group LLC");
        org.setContactEmail("contact@meridianhealth.example");
        org.setContactPhone("+1-555-0100");
        org.setAddress("1 Corporate Plaza");
        org.setCity("Springfield");
        org.setState("IL");
        org.setPostalCode("62701");
        org.setCountry("United States");
        org.setCurrency("USD");
        org.setTimezone("America/Chicago");
        org = organizationRepository.save(org);

        Branch north = branch(org, "Northside Clinic", "BR-NORTH", "12 North Ave", "Springfield");
        Branch east = branch(org, "Eastgate Clinic", "BR-EAST", "48 East Road", "Springfield");
        Branch west = branch(org, "Westpark Clinic", "BR-WEST", "7 West Boulevard", "Springfield");

        for (Branch branch : List.of(north, east, west)) {
            department(branch, "General Medicine", "GENERAL", "CLINICAL");
            department(branch, "Pharmacy", "PHARMACY", "PHARMACY");
            department(branch, "Laboratory", "LAB", "LABORATORY");
            department(branch, "Inventory", "INVENTORY", "LOGISTICS");
            department(branch, "Billing", "BILLING", "FINANCE");
            department(branch, "Human Resources", "HR", "ADMIN");
            department(branch, "Administration", "ADMIN", "ADMIN");
        }

        Map<String, Role> roles = seedRoles(permissions);

        user("superadmin@mederp.dev", "Avery Stone", "Platform Super Admin", org, null,
                roles.get(RoleCodes.SUPER_ADMIN), List.of());
        user("orgadmin@mederp.dev", "Riley Chen", "Organization Administrator", org, null,
                roles.get(RoleCodes.ORGANIZATION_ADMIN), List.of(north, east, west));
        user("branchadmin@mederp.dev", "Morgan Vale", "Branch Administrator", org, north,
                roles.get(RoleCodes.BRANCH_ADMIN), List.of(north));
        user("branchadmin.east@mederp.dev", "Jamie Osei", "Branch Administrator", org, east,
                roles.get(RoleCodes.BRANCH_ADMIN), List.of(east));
        user("doctor@mederp.dev", "Dr. Priya Nair", "General Practitioner", org, north,
                roles.get(RoleCodes.DOCTOR), List.of(north));
        user("doctor.east@mederp.dev", "Dr. Samuel Ortiz", "General Practitioner", org, east,
                roles.get(RoleCodes.DOCTOR), List.of(east));
        user("reception@mederp.dev", "Tessa Brooks", "Receptionist", org, north,
                roles.get(RoleCodes.RECEPTIONIST), List.of(north));
        user("labmanager@mederp.dev", "Ingrid Halvorsen", "Laboratory Manager", org, north,
                roles.get(RoleCodes.LAB_MANAGER), List.of(north));
        user("labtech@mederp.dev", "Owen Blake", "Laboratory Technician", org, north,
                roles.get(RoleCodes.LAB_TECHNICIAN), List.of(north));
        user("pharmacist@mederp.dev", "Nadia Rahman", "Pharmacist", org, north,
                roles.get(RoleCodes.PHARMACIST), List.of(north));
        user("inventory@mederp.dev", "Felix Grant", "Inventory Manager", org, north,
                roles.get(RoleCodes.INVENTORY_MANAGER), List.of(north));
        user("accounts@mederp.dev", "Camille Duarte", "Accountant", org, north,
                roles.get(RoleCodes.ACCOUNTANT), List.of(north));
        user("hr@mederp.dev", "Bruno Lindqvist", "HR Manager", org, north,
                roles.get(RoleCodes.HR_MANAGER), List.of(north));
        user("nurse@mederp.dev", "Sofia Marchetti", "Registered Nurse", org, north,
                roles.get(RoleCodes.NURSE), List.of(north));
    }

    private Map<String, Permission> seedPermissions() {
        Map<String, String> catalog = new LinkedHashMap<>();
        catalog.put(Permissions.ORG_READ, "Organization");
        catalog.put(Permissions.ORG_WRITE, "Organization");
        catalog.put(Permissions.BRANCH_READ, "Branch");
        catalog.put(Permissions.BRANCH_WRITE, "Branch");
        catalog.put(Permissions.DEPARTMENT_READ, "Department");
        catalog.put(Permissions.DEPARTMENT_WRITE, "Department");
        catalog.put(Permissions.USER_READ, "User");
        catalog.put(Permissions.USER_WRITE, "User");
        catalog.put(Permissions.ROLE_READ, "Authorization");
        catalog.put(Permissions.ROLE_WRITE, "Authorization");
        catalog.put(Permissions.PATIENT_READ, "Patient");
        catalog.put(Permissions.PATIENT_WRITE, "Patient");
        catalog.put(Permissions.PATIENT_READ_ORG_WIDE, "Patient");
        catalog.put(Permissions.APPOINTMENT_READ, "Appointment");
        catalog.put(Permissions.APPOINTMENT_WRITE, "Appointment");
        catalog.put(Permissions.DOCTOR_READ, "Doctor");
        catalog.put(Permissions.DOCTOR_WRITE, "Doctor");
        catalog.put(Permissions.CONSULTATION_READ, "Consultation");
        catalog.put(Permissions.CONSULTATION_WRITE, "Consultation");
        catalog.put(Permissions.LAB_READ, "Laboratory");
        catalog.put(Permissions.LAB_WRITE, "Laboratory");
        catalog.put(Permissions.LAB_VERIFY, "Laboratory");
        catalog.put(Permissions.LAB_RELEASE, "Laboratory");
        catalog.put(Permissions.PHARMACY_READ, "Pharmacy");
        catalog.put(Permissions.PHARMACY_WRITE, "Pharmacy");
        catalog.put(Permissions.PHARMACY_DISPENSE, "Pharmacy");
        catalog.put(Permissions.INVENTORY_READ, "Inventory");
        catalog.put(Permissions.INVENTORY_WRITE, "Inventory");
        catalog.put(Permissions.INVENTORY_APPROVE, "Inventory");
        catalog.put(Permissions.BILLING_READ, "Billing");
        catalog.put(Permissions.BILLING_WRITE, "Billing");
        catalog.put(Permissions.BILLING_DISCOUNT, "Billing");
        catalog.put(Permissions.BILLING_REFUND, "Billing");
        catalog.put(Permissions.FINANCE_REPORT_READ, "Finance");
        catalog.put(Permissions.HR_READ, "HR");
        catalog.put(Permissions.HR_WRITE, "HR");
        catalog.put(Permissions.HR_APPROVE, "HR");
        catalog.put(Permissions.SALARY_READ, "HR");
        catalog.put(Permissions.REPORT_BRANCH_READ, "Reports");
        catalog.put(Permissions.REPORT_ORG_READ, "Reports");
        catalog.put(Permissions.NOTIFICATION_READ, "Notification");
        catalog.put(Permissions.AUDIT_READ, "Audit");
        catalog.put(Permissions.DOCUMENT_READ, "Document");
        catalog.put(Permissions.DOCUMENT_WRITE, "Document");
        catalog.put(Permissions.SETTINGS_READ, "Settings");
        catalog.put(Permissions.SETTINGS_WRITE, "Settings");

        Map<String, Permission> saved = new HashMap<>();
        catalog.forEach((code, module) -> saved.put(code,
                permissionRepository.findByCode(code)
                        .orElseGet(() -> permissionRepository.save(new Permission(code, module, code)))));
        return saved;
    }

    private Map<String, Role> seedRoles(Map<String, Permission> permissions) {
        Map<String, Role> roles = new HashMap<>();

        roles.put(RoleCodes.SUPER_ADMIN, role(RoleCodes.SUPER_ADMIN, "Super Administrator",
                "Full platform control across every organization and branch", permissions.values()));

        roles.put(RoleCodes.ORGANIZATION_ADMIN, role(RoleCodes.ORGANIZATION_ADMIN, "Organization Administrator",
                "Manages the organization and its authorized branches",
                pick(permissions, Permissions.ORG_READ, Permissions.ORG_WRITE, Permissions.BRANCH_READ,
                        Permissions.BRANCH_WRITE, Permissions.DEPARTMENT_READ, Permissions.DEPARTMENT_WRITE,
                        Permissions.USER_READ, Permissions.USER_WRITE, Permissions.ROLE_READ, Permissions.ROLE_WRITE,
                        Permissions.PATIENT_READ, Permissions.PATIENT_READ_ORG_WIDE, Permissions.PATIENT_WRITE,
                        Permissions.APPOINTMENT_READ, Permissions.DOCTOR_READ, Permissions.DOCTOR_WRITE,
                        Permissions.CONSULTATION_READ, Permissions.LAB_READ, Permissions.PHARMACY_READ,
                        Permissions.INVENTORY_READ, Permissions.INVENTORY_APPROVE, Permissions.BILLING_READ,
                        Permissions.BILLING_WRITE, Permissions.FINANCE_REPORT_READ, Permissions.HR_READ,
                        Permissions.REPORT_BRANCH_READ, Permissions.REPORT_ORG_READ, Permissions.NOTIFICATION_READ,
                        Permissions.AUDIT_READ, Permissions.DOCUMENT_READ, Permissions.DOCUMENT_WRITE,
                        Permissions.SETTINGS_READ, Permissions.SETTINGS_WRITE)));

        roles.put(RoleCodes.BRANCH_ADMIN, role(RoleCodes.BRANCH_ADMIN, "Branch Administrator",
                "Runs a single branch and all of its departments",
                pick(permissions, Permissions.BRANCH_READ, Permissions.DEPARTMENT_READ, Permissions.DEPARTMENT_WRITE,
                        Permissions.USER_READ, Permissions.USER_WRITE, Permissions.PATIENT_READ, Permissions.PATIENT_WRITE,
                        Permissions.APPOINTMENT_READ, Permissions.APPOINTMENT_WRITE, Permissions.DOCTOR_READ,
                        Permissions.DOCTOR_WRITE, Permissions.CONSULTATION_READ, Permissions.LAB_READ,
                        Permissions.LAB_WRITE, Permissions.LAB_VERIFY, Permissions.LAB_RELEASE,
                        Permissions.PHARMACY_READ, Permissions.PHARMACY_WRITE, Permissions.PHARMACY_DISPENSE,
                        Permissions.INVENTORY_READ, Permissions.INVENTORY_WRITE, Permissions.INVENTORY_APPROVE,
                        Permissions.BILLING_READ, Permissions.BILLING_WRITE, Permissions.BILLING_DISCOUNT,
                        Permissions.BILLING_REFUND, Permissions.FINANCE_REPORT_READ, Permissions.HR_READ,
                        Permissions.HR_WRITE, Permissions.HR_APPROVE, Permissions.REPORT_BRANCH_READ,
                        Permissions.NOTIFICATION_READ, Permissions.AUDIT_READ, Permissions.DOCUMENT_READ,
                        Permissions.DOCUMENT_WRITE, Permissions.SETTINGS_READ)));

        roles.put(RoleCodes.DOCTOR, role(RoleCodes.DOCTOR, "Doctor",
                "Clinical access to assigned patients and consultations",
                pick(permissions, Permissions.PATIENT_READ, Permissions.APPOINTMENT_READ, Permissions.APPOINTMENT_WRITE,
                        Permissions.CONSULTATION_READ, Permissions.CONSULTATION_WRITE, Permissions.LAB_READ,
                        Permissions.PHARMACY_READ, Permissions.DOCTOR_READ, Permissions.DOCUMENT_READ,
                        Permissions.DOCUMENT_WRITE, Permissions.NOTIFICATION_READ, Permissions.BILLING_READ)));

        roles.put(RoleCodes.RECEPTIONIST, role(RoleCodes.RECEPTIONIST, "Receptionist",
                "Patient registration and appointment coordination",
                pick(permissions, Permissions.PATIENT_READ, Permissions.PATIENT_WRITE, Permissions.APPOINTMENT_READ,
                        Permissions.APPOINTMENT_WRITE, Permissions.DOCTOR_READ, Permissions.BILLING_READ,
                        Permissions.BILLING_WRITE, Permissions.DOCUMENT_READ, Permissions.DOCUMENT_WRITE,
                        Permissions.NOTIFICATION_READ)));

        roles.put(RoleCodes.LAB_MANAGER, role(RoleCodes.LAB_MANAGER, "Laboratory Manager",
                "Laboratory operations, verification and release",
                pick(permissions, Permissions.LAB_READ, Permissions.LAB_WRITE, Permissions.LAB_VERIFY,
                        Permissions.LAB_RELEASE, Permissions.PATIENT_READ, Permissions.APPOINTMENT_READ,
                        Permissions.CONSULTATION_READ, Permissions.DOCUMENT_READ, Permissions.DOCUMENT_WRITE,
                        Permissions.NOTIFICATION_READ, Permissions.BILLING_READ)));

        roles.put(RoleCodes.LAB_TECHNICIAN, role(RoleCodes.LAB_TECHNICIAN, "Laboratory Technician",
                "Processes assigned lab requests and records results",
                pick(permissions, Permissions.LAB_READ, Permissions.LAB_WRITE, Permissions.PATIENT_READ,
                        Permissions.DOCUMENT_READ, Permissions.DOCUMENT_WRITE, Permissions.NOTIFICATION_READ)));

        roles.put(RoleCodes.PHARMACIST, role(RoleCodes.PHARMACIST, "Pharmacist",
                "Prescription review, dispensing and pharmacy stock",
                pick(permissions, Permissions.PHARMACY_READ, Permissions.PHARMACY_WRITE, Permissions.PHARMACY_DISPENSE,
                        Permissions.INVENTORY_READ, Permissions.PATIENT_READ, Permissions.CONSULTATION_READ,
                        Permissions.BILLING_READ, Permissions.BILLING_WRITE, Permissions.DOCUMENT_READ,
                        Permissions.NOTIFICATION_READ)));

        roles.put(RoleCodes.INVENTORY_MANAGER, role(RoleCodes.INVENTORY_MANAGER, "Inventory Manager",
                "Stock, suppliers, purchases and transfers",
                pick(permissions, Permissions.INVENTORY_READ, Permissions.INVENTORY_WRITE, Permissions.INVENTORY_APPROVE,
                        Permissions.PHARMACY_READ, Permissions.NOTIFICATION_READ, Permissions.DOCUMENT_READ,
                        Permissions.REPORT_BRANCH_READ)));

        roles.put(RoleCodes.ACCOUNTANT, role(RoleCodes.ACCOUNTANT, "Accountant",
                "Billing, payments and financial reporting",
                pick(permissions, Permissions.BILLING_READ, Permissions.BILLING_WRITE, Permissions.BILLING_DISCOUNT,
                        Permissions.BILLING_REFUND, Permissions.FINANCE_REPORT_READ, Permissions.REPORT_BRANCH_READ,
                        Permissions.PATIENT_READ, Permissions.APPOINTMENT_READ, Permissions.DOCUMENT_READ,
                        Permissions.NOTIFICATION_READ)));

        roles.put(RoleCodes.HR_MANAGER, role(RoleCodes.HR_MANAGER, "HR Manager",
                "Staff records, attendance and leave",
                pick(permissions, Permissions.HR_READ, Permissions.HR_WRITE, Permissions.HR_APPROVE,
                        Permissions.SALARY_READ, Permissions.USER_READ, Permissions.REPORT_BRANCH_READ,
                        Permissions.NOTIFICATION_READ, Permissions.DOCUMENT_READ, Permissions.DOCUMENT_WRITE)));

        roles.put(RoleCodes.NURSE, role(RoleCodes.NURSE, "Nurse",
                "Assigned clinical workflows",
                pick(permissions, Permissions.PATIENT_READ, Permissions.APPOINTMENT_READ, Permissions.CONSULTATION_READ,
                        Permissions.LAB_READ, Permissions.DOCUMENT_READ, Permissions.NOTIFICATION_READ)));

        return roles;
    }

    private Set<Permission> pick(Map<String, Permission> all, String... codes) {
        Set<Permission> set = new LinkedHashSet<>();
        for (String code : codes) {
            Permission p = all.get(code);
            if (p != null) set.add(p);
        }
        return set;
    }

    private Role role(String code, String name, String description, java.util.Collection<Permission> permissions) {
        return roleRepository.findByCode(code).orElseGet(() -> {
            Role r = new Role();
            r.setCode(code);
            r.setName(name);
            r.setDescription(description);
            r.setSystemRole(true);
            r.setPermissions(new LinkedHashSet<>(permissions));
            return roleRepository.save(r);
        });
    }

    private Branch branch(Organization org, String name, String code, String address, String city) {
        return branchRepository.findByOrganizationIdAndCode(org.getId(), code).orElseGet(() -> {
            Branch b = new Branch();
            b.setOrganization(org);
            b.setName(name);
            b.setCode(code);
            b.setAddress(address);
            b.setCity(city);
            b.setState("IL");
            b.setPostalCode("62701");
            b.setContactNumber("+1-555-0110");
            b.setEmail(code.toLowerCase() + "@meridianhealth.example");
            b.setTimezone("America/Chicago");
            return branchRepository.save(b);
        });
    }

    private void department(Branch branch, String name, String code, String kind) {
        if (departmentRepository.existsByBranchIdAndCode(branch.getId(), code)) return;
        Department d = new Department();
        d.setBranch(branch);
        d.setName(name);
        d.setCode(code);
        d.setKind(kind);
        departmentRepository.save(d);
    }

    private void user(String email, String fullName, String designation, Organization org, Branch home,
                      Role role, List<Branch> assignments) {
        if (userRepository.existsByEmailIgnoreCase(email)) return;
        User u = new User();
        u.setOrganization(org);
        u.setHomeBranch(home);
        u.setEmail(email);
        u.setFullName(fullName);
        u.setDesignation(designation);
        u.setPhone("+1-555-0142");
        u.setPasswordHash(passwordEncoder.encode(defaultPassword));
        u.setEnabled(true);
        u.setRoles(new LinkedHashSet<>(Set.of(role)));
        u = userRepository.save(u);

        for (Branch branch : assignments) {
            if (assignmentRepository.existsByUserIdAndBranchId(u.getId(), branch.getId())) continue;
            UserBranchAssignment a = new UserBranchAssignment();
            a.setUser(u);
            a.setBranch(branch);
            a.setAssignmentRole(role.getCode());
            assignmentRepository.save(a);
        }
    }
}
