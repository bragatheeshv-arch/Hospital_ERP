package com.medicalerp.auth;

import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserRepository;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;

/**
 * Persists a failed-login attempt in its own transaction.
 *
 * <p>{@code AuthService.login} runs in a transaction that is rolled back when it
 * throws {@code INVALID_CREDENTIALS}, so incrementing the failure counter (or
 * writing the attempt) inside that transaction would lose the increment and
 * lockout would never trigger. This bean runs with
 * {@link Propagation#REQUIRES_NEW}: it suspends the caller's transaction,
 * reloads the user by id in a fresh transaction, applies the counter/lockout
 * update and the {@code LOGIN_FAILED} audit row, and commits — all before the
 * caller throws. Scalars are passed instead of the caller's managed
 * {@link User} entity because that entity belongs to the suspended
 * persistence context.</p>
 *
 * <p>Lockout semantics are identical to the previous inline logic: increment;
 * at {@code maxFailedAttempts} set {@code lockedUntil = now + lockoutDuration}
 * and reset the counter to 0.</p>
 */
@Component
public class LoginAttemptRecorder {

    private final UserRepository userRepository;
    private final AuditService auditService;

    public LoginAttemptRecorder(UserRepository userRepository, AuditService auditService) {
        this.userRepository = userRepository;
        this.auditService = auditService;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordFailure(Long userId, int maxFailedAttempts, Duration lockoutDuration, String ipAddress) {
        if (userId == null) {
            return;
        }
        userRepository.findById(userId).ifPresent(user -> {
            int attempts = user.getFailedLoginAttempts() + 1;
            user.setFailedLoginAttempts(attempts);
            if (attempts >= maxFailedAttempts) {
                user.setLockedUntil(Instant.now().plus(lockoutDuration));
                user.setFailedLoginAttempts(0);
            }
            userRepository.save(user);

            auditService.record(new AuditService.AuditEntry(
                    user.getOrganization().getId(),
                    null,
                    user.getId(),
                    user.getEmail(),
                    AuditActions.LOGIN_FAILED,
                    "user",
                    String.valueOf(user.getId()),
                    "Bad password",
                    CorrelationIdFilter.current(),
                    ipAddress));
        });
    }
}
