package com.medicalerp.notification;

/**
 * Outbound email transport. Application code depends on this interface only;
 * the bean active under the current profile decides whether delivery is real.
 * Dev uses DevEmailSender (logs and discards), prod uses ProdEmailSender which
 * fails fast until a real provider adapter is supplied.
 */
public interface EmailSender {

    /**
     * Sends a plain-text email. Implementations must not throw for a missing
     * recipient in dev; production adapters may surface provider failures.
     */
    void send(String to, String subject, String body);
}
