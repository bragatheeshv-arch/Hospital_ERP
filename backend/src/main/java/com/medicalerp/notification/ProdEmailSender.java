package com.medicalerp.notification;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * Production email stub. Two guarantees, both deliberate:
 *
 * 1. Startup fails if no provider is configured — a production deployment must
 *    never boot believing email works when it does not.
 * 2. send() fails loudly rather than pretending to deliver. A real adapter
 *    (SES, SendGrid, SMTP relay) must replace this bean before launch.
 */
@Component
@Profile("prod")
public class ProdEmailSender implements EmailSender {

    public ProdEmailSender(@Value("${app.notifications.email.provider:}") String provider) {
        if (provider == null || provider.isBlank()) {
            throw new IllegalStateException("Email provider not configured — set app.notifications.email.provider");
        }
    }

    @Override
    public void send(String to, String subject, String body) {
        throw new IllegalStateException("Email provider not configured — set app.notifications.email.provider");
    }
}
