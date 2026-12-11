package com.medicalerp.seed;

import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.seed.CoreDevSeeder;
import com.medicalerp.department.repository.DepartmentRepository;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.role.entity.Role;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.role.repository.PermissionRepository;
import com.medicalerp.role.repository.RoleRepository;
import com.medicalerp.user.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * CoreDevSeeder idempotency, exercised by calling {@code seed()} directly
 * (in the test profile the @Profile("dev") DevSeedRunner never calls it —
 * app.seed.enabled is also false — so the bean exists but nothing has run).
 *
 * <p>The guard is {@code if (userRepository.count() > 0) return;}, so the
 * second run is a no-op once the first has created demo users. Expected
 * first-run catalog, read from the seeder itself: 1 org (MHG), 3 branches,
 * 7 departments per branch, 46 permissions, 12 roles, 14 demo users.</p>
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class CoreDevSeederTest {

    @Autowired
    private CoreDevSeeder coreDevSeeder;

    @Autowired
    private OrganizationRepository organizationRepository;

    @Autowired
    private BranchRepository branchRepository;

    @Autowired
    private DepartmentRepository departmentRepository;

    @Autowired
    private PermissionRepository permissionRepository;

    @Autowired
    private RoleRepository roleRepository;

    @Autowired
    private UserRepository userRepository;

    @Test
    void seedCreatesCatalogAndIsIdempotent() {
        assertEquals(0, userRepository.count());

        coreDevSeeder.seed();

        long organizations = organizationRepository.count();
        long branches = branchRepository.count();
        long departments = departmentRepository.count();
        long permissions = permissionRepository.count();
        long roles = roleRepository.count();
        long users = userRepository.count();

        assertEquals(1, organizations);
        assertTrue(organizationRepository.findByCode("MHG").isPresent());
        assertEquals(3, branches);
        assertEquals(21, departments);
        assertEquals(46, permissions);
        assertEquals(12, roles);
        assertEquals(14, users);
        assertTrue(userRepository.existsByEmailIgnoreCase("superadmin@mederp.dev"));

        coreDevSeeder.seed();

        assertEquals(organizations, organizationRepository.count());
        assertEquals(branches, branchRepository.count());
        assertEquals(departments, departmentRepository.count());
        assertEquals(permissions, permissionRepository.count());
        assertEquals(roles, roleRepository.count());
        assertEquals(users, userRepository.count());
    }

    @Test
    void seedCreatesSuperAdminRoleWithFullPermissionCatalog() {
        coreDevSeeder.seed();

        Role superAdmin = roleRepository.findByCode(RoleCodes.SUPER_ADMIN).orElseThrow();
        assertThat(superAdmin.isSystemRole()).isTrue();
        assertThat(superAdmin.getPermissions()).hasSize(46);
        assertThat(superAdmin.getPermissions().stream().map(p -> p.getCode()))
                .contains(Permissions.PATIENT_READ, Permissions.BILLING_REFUND,
                        Permissions.LAB_RELEASE, Permissions.SETTINGS_WRITE);

        assertThat(permissionRepository.findAllByOrderByModuleAscCodeAsc())
                .hasSize(46)
                .extracting(p -> p.getCode())
                .contains(Permissions.ORG_READ, Permissions.PATIENT_READ_ORG_WIDE,
                        Permissions.BILLING_DISCOUNT, Permissions.AUDIT_READ);
    }
}
