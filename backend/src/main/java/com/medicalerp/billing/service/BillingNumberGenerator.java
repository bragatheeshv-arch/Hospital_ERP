package com.medicalerp.billing.service;

import jakarta.persistence.EntityManager;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Instant;

/**
 * Allocates the numeric tail of invoice and receipt numbers.
 *
 * <p>The upsert is a single atomic statement: an insert seeds the scope at 1,
 * a duplicate key bumps it in place. Because the statement holds the row's
 * exclusive lock until the surrounding transaction completes, two concurrent
 * documents can never read the same value. The scope row also rolls back with
 * the document, so a failed creation cannot burn a number.</p>
 */
@Component
public class BillingNumberGenerator {

    private final EntityManager entityManager;

    public BillingNumberGenerator(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    /**
     * Raises the scope floor to at least {@code minimum} without consuming a
     * number. Used to self-heal sequences that lag behind pre-existing
     * documents (e.g. rows inserted by seeders with hand-written numbers):
     * afterwards {@link #next(String)} can never reissue an existing suffix.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void advanceScopeToAtLeast(String scopeKey, long minimum) {
        if (minimum < 1) {
            return;
        }
        Timestamp now = Timestamp.from(Instant.now());
        entityManager.createNativeQuery("""
                        INSERT INTO billing_number_sequences (scope_key, next_value, created_at, updated_at)
                        VALUES (:scopeKey, :minimum, :now, :now)
                        ON DUPLICATE KEY UPDATE next_value = GREATEST(next_value, :minimum), updated_at = :now
                        """)
                .setParameter("scopeKey", scopeKey)
                .setParameter("minimum", minimum)
                .setParameter("now", now)
                .executeUpdate();
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public long next(String scopeKey) {
        Timestamp now = Timestamp.from(Instant.now());
        entityManager.createNativeQuery("""
                        INSERT INTO billing_number_sequences (scope_key, next_value, created_at, updated_at)
                        VALUES (:scopeKey, 1, :now, :now)
                        ON DUPLICATE KEY UPDATE next_value = next_value + 1, updated_at = :now
                        """)
                .setParameter("scopeKey", scopeKey)
                .setParameter("now", now)
                .executeUpdate();
        Object value = entityManager.createNativeQuery(
                        "select next_value from billing_number_sequences where scope_key = :scopeKey")
                .setParameter("scopeKey", scopeKey)
                .getSingleResult();
        return ((Number) value).longValue();
    }
}
