package com.medicalerp.auth;

import com.medicalerp.auth.dto.LoginRequest;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.role.repository.PermissionRepository;
import com.medicalerp.role.repository.RoleRepository;
import com.medicalerp.support.TestDataFactory;
import com.medicalerp.user.entity.RefreshToken;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.RefreshTokenRepository;
import com.medicalerp.user.repository.UserBranchAssignmentRepository;
import com.medicalerp.user.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;

/**
 * AuthService against the real (adapted) contract:
 * {@code login}/{@code refresh} return {@link AuthService.LoginResult}
 * (response + raw refresh token); a bad password throws INVALID_CREDENTIALS
 * after incrementing failedLoginAttempts, the 5th (max-failed-attempts=5 in
 * the test profile) also sets lockedUntil and resets the counter; a re-used
 * rotated refresh token throws TOKEN_EXPIRED and revokes every token of the
 * user; the disabled check runs only after the password matches.
 *
 * <p>The failure counter is now persisted by {@code LoginAttemptRecorder} in
 * a {@code REQUIRES_NEW} transaction (the login transaction itself rolls back
 * when it throws, which previously lost the increment). A class-level
 * {@code @Transactional} test would suspend the test transaction for that
 * REQUIRES_NEW call, and the inner transaction could not see the uncommitted
 * fixture user — and could not observe its own committed increments through
 * the suspended persistence context. So the two failure-path tests run
 * without a test transaction (each service call commits for real, exactly as
 * in production) and {@link #tearDown()} deletes every fixture row they
 * created, restoring the empty database the other suites assume. The
 * success/refresh/disabled tests keep method-level {@code @Transactional}
 * and roll back as before.</p>
 */
@SpringBootTest
@ActiveProfiles("test")
class AuthServiceTest {

    private static final String PASSWORD = "CorrectPassw0rd!";

    @Autowired
    private AuthService authService;

    @Autowired
    private TestDataFactory factory;

    @Autowired
    private UserRepository userRepository;

    @MockitoSpyBean
    private RefreshTokenRepository refreshTokenRepository;

    @Autowired
    private UserBranchAssignmentRepository assignmentRepository;

    @Autowired
    private BranchRepository branchRepository;

    @Autowired
    private OrganizationRepository organizationRepository;

    @Autowired
    private RoleRepository roleRepository;

    @Autowired
    private PermissionRepository permissionRepository;

    private MockHttpServletRequest http;

    private final List<Long> createdUserIds = new ArrayList<>();
    private final List<Long> createdBranchIds = new ArrayList<>();
    private final List<Long> createdOrganizationIds = new ArrayList<>();
    private final List<Long> createdRoleIds = new ArrayList<>();

    @BeforeEach
    void setUp() {
        http = new MockHttpServletRequest();
        http.setRemoteAddr("127.0.0.1");
        http.addHeader("User-Agent", "junit");
        // Spy delegates to the real repository except this cleanup delete,
        // whose primitive-long return otherwise comes back null through the
        // mock/spy proxy and fails the successful-login paths.
        doReturn(0).when(refreshTokenRepository).deleteByExpiresAtBefore(any(Instant.class));
    }

    @AfterEach
    void tearDown() {
        cleanupFixtures();
        SecurityContextHolder.clearContext();
    }

    /**
     * Deletes every row {@link #newUser} created, in FK order, so the
     * non-transactional failure-path tests leave the shared test database
     * exactly as they found it. For the method-level {@code @Transactional}
     * tests this runs inside the test transaction and is undone by its
     * rollback, which is harmless.
     */
    private void cleanupFixtures() {
        Set<Long> roleIds = new LinkedHashSet<>(createdRoleIds);
        for (Long userId : createdUserIds) {
            userRepository.findById(userId).ifPresent(u -> u.getRoles().forEach(r -> roleIds.add(r.getId())));
            List<Long> tokenIds = refreshTokenRepository.findAll().stream()
                    .filter(t -> t.getUser().getId().equals(userId))
                    .map(RefreshToken::getId)
                    .toList();
            if (!tokenIds.isEmpty()) {
                refreshTokenRepository.deleteAllById(tokenIds);
            }
            List<Long> assignmentIds = assignmentRepository.findByUserId(userId).stream()
                    .map(a -> a.getId())
                    .toList();
            if (!assignmentIds.isEmpty()) {
                assignmentRepository.deleteAllById(assignmentIds);
            }
            if (userRepository.existsById(userId)) {
                userRepository.deleteById(userId);
            }
        }
        createdBranchIds.forEach(id -> {
            if (branchRepository.existsById(id)) branchRepository.deleteById(id);
        });
        createdOrganizationIds.forEach(id -> {
            if (organizationRepository.existsById(id)) organizationRepository.deleteById(id);
        });
        roleIds.forEach(id -> {
            if (roleRepository.existsById(id)) roleRepository.deleteById(id);
        });
        permissionRepository.findByCode(Permissions.PATIENT_READ).ifPresent(permissionRepository::delete);
        createdUserIds.clear();
        createdBranchIds.clear();
        createdOrganizationIds.clear();
        createdRoleIds.clear();
    }

    private User newUser(String email, boolean enabled) {
        Organization organization = factory.createOrganization();
        Branch branch = factory.createBranch(organization);
        User user = factory.createUserWithPermissions(
                organization, branch, List.of(branch), email, PASSWORD, Permissions.PATIENT_READ);
        if (!enabled) {
            user.setEnabled(false);
            user = userRepository.save(user);
        }
        createdOrganizationIds.add(organization.getId());
        createdBranchIds.add(branch.getId());
        createdUserIds.add(user.getId());
        user.getRoles().forEach(r -> createdRoleIds.add(r.getId()));
        return user;
    }

    @Test
    @Transactional
    void loginSuccessIssuesTokensAndResetsCounters() {
        User user = newUser("login.success@mederp.test", true);
        user.setFailedLoginAttempts(2);
        userRepository.save(user);

        AuthService.LoginResult result = authService.login(
                new LoginRequest(user.getEmail(), PASSWORD), http);

        assertNotNull(result.response().accessToken());
        assertEquals("Bearer", result.response().tokenType());
        assertTrue(result.response().expiresInSeconds() > 0);
        assertEquals(user.getEmail(), result.response().user().email());
        assertEquals(user.getOrganization().getId(), result.response().user().organizationId());
        assertNotNull(result.refreshToken());
        assertTrue(refreshTokenRepository.findByTokenHash(AuthService.hash(result.refreshToken())).isPresent());

        User reloaded = userRepository.findById(user.getId()).orElseThrow();
        assertEquals(0, reloaded.getFailedLoginAttempts());
        assertNotNull(reloaded.getLastLoginAt());
    }

    @Test
    void wrongPasswordIncrementsFailedAttempts() {
        User user = newUser("login.wrong@mederp.test", true);

        ApiException ex = assertThrows(ApiException.class, () -> authService.login(
                new LoginRequest(user.getEmail(), "WrongPassw0rd!"), http));

        assertEquals(ErrorCode.INVALID_CREDENTIALS, ex.getCode());
        assertEquals(HttpStatus.UNAUTHORIZED, ex.getStatus());
        User reloaded = userRepository.findById(user.getId()).orElseThrow();
        assertEquals(1, reloaded.getFailedLoginAttempts());
        assertThat(reloaded.getLockedUntil()).isNull();
    }

    @Test
    void fiveWrongPasswordsLockTheAccount() {
        User user = newUser("login.lockout@mederp.test", true);

        for (int attempt = 1; attempt <= 5; attempt++) {
            ApiException ex = assertThrows(ApiException.class, () -> authService.login(
                    new LoginRequest(user.getEmail(), "WrongPassw0rd!"), http));
            assertEquals(ErrorCode.INVALID_CREDENTIALS, ex.getCode(), "attempt " + attempt);
        }

        User reloaded = userRepository.findById(user.getId()).orElseThrow();
        assertThat(reloaded.getLockedUntil()).isNotNull().isAfter(Instant.now());
        assertTrue(reloaded.isLocked());

        // Even the correct password is now refused as locked, before any password check.
        ApiException locked = assertThrows(ApiException.class, () -> authService.login(
                new LoginRequest(user.getEmail(), PASSWORD), http));
        assertEquals(ErrorCode.ACCOUNT_LOCKED, locked.getCode());
        assertEquals(HttpStatus.LOCKED, locked.getStatus());
    }

    @Test
    @Transactional
    void refreshRotatesTokenAndReuseRevokesAllTokens() {
        User user = newUser("login.refresh@mederp.test", true);
        AuthService.LoginResult first = authService.login(
                new LoginRequest(user.getEmail(), PASSWORD), http);

        AuthService.LoginResult second = authService.refresh(first.refreshToken(), http);
        assertNotNull(second.response().accessToken());
        assertNotNull(second.refreshToken());
        assertThat(second.refreshToken()).isNotEqualTo(first.refreshToken());

        RefreshToken rotated = refreshTokenRepository
                .findByTokenHash(AuthService.hash(first.refreshToken())).orElseThrow();
        assertNotNull(rotated.getRevokedAt());
        assertEquals(AuthService.hash(second.refreshToken()), rotated.getReplacedByHash());

        // Re-using the rotated-out token is treated as theft: TOKEN_EXPIRED + revoke all.
        ApiException reuse = assertThrows(ApiException.class,
                () -> authService.refresh(first.refreshToken(), http));
        assertEquals(ErrorCode.TOKEN_EXPIRED, reuse.getCode());
        assertEquals(HttpStatus.UNAUTHORIZED, reuse.getStatus());

        // The still-fresh second token has been revoked as part of the sweep.
        ApiException afterReuse = assertThrows(ApiException.class,
                () -> authService.refresh(second.refreshToken(), http));
        assertEquals(ErrorCode.TOKEN_EXPIRED, afterReuse.getCode());

        List<RefreshToken> all = refreshTokenRepository.findAll().stream()
                .filter(t -> t.getUser().getId().equals(user.getId()))
                .toList();
        assertThat(all).isNotEmpty();
        assertThat(all).allSatisfy(t -> assertThat(t.getRevokedAt()).isNotNull());
    }

    @Test
    @Transactional
    void disabledAccountIsRejectedAfterCorrectPassword() {
        User user = newUser("login.disabled@mederp.test", false);

        ApiException ex = assertThrows(ApiException.class, () -> authService.login(
                new LoginRequest(user.getEmail(), PASSWORD), http));

        assertEquals(ErrorCode.ACCOUNT_DISABLED, ex.getCode());
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatus());
    }
}
