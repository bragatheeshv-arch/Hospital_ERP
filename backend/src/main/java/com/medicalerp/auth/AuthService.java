package com.medicalerp.auth;

import com.medicalerp.auth.dto.ChangePasswordRequest;
import com.medicalerp.auth.dto.LoginRequest;
import com.medicalerp.auth.dto.LoginResponse;
import com.medicalerp.auth.dto.UserSessionDto;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.security.AppUserDetailsService;
import com.medicalerp.security.JwtService;
import com.medicalerp.security.UserPrincipal;
import com.medicalerp.user.entity.RefreshToken;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.RefreshTokenRepository;
import com.medicalerp.user.repository.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;

@Service
public class AuthService {

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final AppUserDetailsService userDetailsService;
    private final AuditService auditService;
    private final LoginAttemptRecorder loginAttemptRecorder;

    @Value("${app.security.login.max-failed-attempts}")
    private int maxFailedAttempts;
    @Value("${app.security.login.lockout-duration}")
    private Duration lockoutDuration;
    @Value("${app.security.jwt.refresh-token-ttl}")
    private Duration refreshTtl;

    private final SecureRandom random = new SecureRandom();

    public AuthService(UserRepository userRepository,
                       RefreshTokenRepository refreshTokenRepository,
                       PasswordEncoder passwordEncoder,
                       JwtService jwtService,
                       AppUserDetailsService userDetailsService,
                       AuditService auditService,
                       LoginAttemptRecorder loginAttemptRecorder) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.userDetailsService = userDetailsService;
        this.auditService = auditService;
        this.loginAttemptRecorder = loginAttemptRecorder;
    }

    @Transactional
    public LoginResult login(LoginRequest request, HttpServletRequest http) {
        User user = userRepository.findByEmailIgnoreCase(request.email().trim()).orElse(null);

        if (user == null) {
            audit(null, null, AuditActions.LOGIN_FAILED, "user", null, "Unknown email", http);
            throw new ApiException(ErrorCode.INVALID_CREDENTIALS, HttpStatus.UNAUTHORIZED, "Invalid email or password");
        }
        if (user.isLocked()) {
            audit(user, null, AuditActions.LOGIN_FAILED, "user", String.valueOf(user.getId()), "Account locked", http);
            throw new ApiException(ErrorCode.ACCOUNT_LOCKED, HttpStatus.LOCKED, "Account is temporarily locked. Try again later.");
        }
        if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            // The counter/lockout and the LOGIN_FAILED audit are persisted by
            // LoginAttemptRecorder in a REQUIRES_NEW transaction: this method's
            // transaction rolls back when the exception below is thrown, which
            // would otherwise lose the increment and lockout (and duplicate the
            // audit if it were also written here).
            loginAttemptRecorder.recordFailure(user.getId(), maxFailedAttempts, lockoutDuration,
                    http == null ? null : http.getRemoteAddr());
            throw new ApiException(ErrorCode.INVALID_CREDENTIALS, HttpStatus.UNAUTHORIZED, "Invalid email or password");
        }
        if (!user.isEnabled()) {
            throw new ApiException(ErrorCode.ACCOUNT_DISABLED, HttpStatus.FORBIDDEN, "Account is disabled");
        }

        user.setFailedLoginAttempts(0);
        user.setLockedUntil(null);
        user.setLastLoginAt(Instant.now());
        userRepository.save(user);

        UserPrincipal principal = userDetailsService.loadById(user.getId());
        String accessToken = jwtService.issueAccessToken(principal);
        String refreshToken = issueRefreshToken(user, http);

        audit(user, null, AuditActions.LOGIN_SUCCESS, "user", String.valueOf(user.getId()), "Login", http);

        return new LoginResult(new LoginResponse(accessToken, "Bearer",
                jwtService.getAccessTtl().toSeconds(), toSession(principal, user)), refreshToken);
    }

    @Transactional
    public LoginResult refresh(String rawRefreshToken, HttpServletRequest http) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            throw new ApiException(ErrorCode.TOKEN_INVALID, HttpStatus.UNAUTHORIZED, "Refresh token missing");
        }
        RefreshToken stored = refreshTokenRepository.findByTokenHash(hash(rawRefreshToken))
                .orElseThrow(() -> new ApiException(ErrorCode.TOKEN_INVALID, HttpStatus.UNAUTHORIZED, "Refresh token invalid"));
        if (!stored.isActive()) {
            // Reuse of a revoked token: revoke every token for that user and demand a fresh login.
            revokeAllForUser(stored.getUser().getId());
            throw new ApiException(ErrorCode.TOKEN_EXPIRED, HttpStatus.UNAUTHORIZED, "Refresh token expired");
        }
        User user = stored.getUser();
        if (!user.isEnabled()) {
            throw new ApiException(ErrorCode.ACCOUNT_DISABLED, HttpStatus.FORBIDDEN, "Account is disabled");
        }

        stored.setRevokedAt(Instant.now());
        String newRaw = issueRefreshToken(user, http);
        stored.setReplacedByHash(hash(newRaw));
        refreshTokenRepository.save(stored);

        UserPrincipal principal = userDetailsService.loadById(user.getId());
        String accessToken = jwtService.issueAccessToken(principal);

        audit(user, null, AuditActions.TOKEN_REFRESH, "user", String.valueOf(user.getId()), "Token rotated", http);

        return new LoginResult(new LoginResponse(accessToken, "Bearer",
                jwtService.getAccessTtl().toSeconds(), toSession(principal, user)), newRaw);
    }

    @Transactional
    public void logout(String rawRefreshToken, HttpServletRequest http) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) return;
        refreshTokenRepository.findByTokenHash(hash(rawRefreshToken)).ifPresent(token -> {
            token.setRevokedAt(Instant.now());
            refreshTokenRepository.save(token);
            audit(token.getUser(), null, AuditActions.LOGOUT, "user",
                    String.valueOf(token.getUser().getId()), "Logout", http);
        });
    }

    @Transactional
    public void changePassword(ChangePasswordRequest request) {
        Object principal = SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        if (!(principal instanceof UserPrincipal p)) {
            throw new ApiException(ErrorCode.AUTHENTICATION_FAILED, HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        User user = userRepository.findById(p.getUserId()).orElseThrow(() -> ApiException.notFound("User"));
        if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
            throw new ApiException(ErrorCode.INVALID_CREDENTIALS, HttpStatus.BAD_REQUEST, "Current password is incorrect");
        }
        if (passwordEncoder.matches(request.newPassword(), user.getPasswordHash())) {
            throw ApiException.badRequest("New password must differ from the current password");
        }
        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        user.setMustChangePassword(false);
        userRepository.save(user);
        // Invalidate every refresh token: password change forces re-authentication everywhere.
        revokeAllForUser(user.getId());
        audit(user, null, AuditActions.PASSWORD_CHANGED, "user", String.valueOf(user.getId()),
                "Password changed", null);
    }

    @Transactional(readOnly = true)
    public UserSessionDto me() {
        UserPrincipal principal = (UserPrincipal) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        User user = userRepository.findById(principal.getUserId()).orElseThrow(() -> ApiException.notFound("User"));
        return toSession(principal, user);
    }

    public UserSessionDto toSession(UserPrincipal p, User user) {
        Branch home = user.getHomeBranch();
        return new UserSessionDto(
                p.getUserId(),
                p.getEmail(),
                p.getFullName(),
                user.getDesignation(),
                p.getOrganizationId(),
                user.getOrganization().getName(),
                p.getHomeBranchId(),
                p.getBranchIds(),
                p.getRoleCodes(),
                p.getPermissions(),
                p.isMustChangePassword()
        );
    }

    private String issueRefreshToken(User user, HttpServletRequest http) {
        byte[] bytes = new byte[64];
        random.nextBytes(bytes);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);

        RefreshToken token = new RefreshToken();
        token.setUser(user);
        token.setTokenHash(hash(raw));
        token.setExpiresAt(Instant.now().plus(refreshTtl));
        token.setUserAgent(http == null ? null : truncate(http.getHeader("User-Agent"), 250));
        token.setIpAddress(http == null ? null : truncate(http.getRemoteAddr(), 60));
        refreshTokenRepository.save(token);

        refreshTokenRepository.deleteByExpiresAtBefore(Instant.now().minus(Duration.ofDays(1)));
        return raw;
    }

    private void revokeAllForUser(Long userId) {
        refreshTokenRepository.findAll().stream()
                .filter(t -> t.getUser().getId().equals(userId))
                .filter(t -> t.getRevokedAt() == null)
                .forEach(t -> {
                    t.setRevokedAt(Instant.now());
                    refreshTokenRepository.save(t);
                });
    }

    private void audit(User user, Long branchId, String action, String entityType,
                       String entityId, String details, HttpServletRequest http) {
        auditService.record(new AuditService.AuditEntry(
                user == null ? null : user.getOrganization().getId(),
                branchId,
                user == null ? null : user.getId(),
                user == null ? null : user.getEmail(),
                action, entityType, entityId, details,
                CorrelationIdFilter.current(),
                http == null ? null : http.getRemoteAddr()
        ));
    }

    private static String truncate(String value, int max) {
        if (value == null) return null;
        return value.length() <= max ? value : value.substring(0, max);
    }

    public static String hash(String raw) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    public record LoginResult(LoginResponse response, String refreshToken) {}
}
