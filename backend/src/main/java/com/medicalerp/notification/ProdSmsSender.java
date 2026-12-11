package com.medicalerp.notification;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * Production SMS stub. Startup fails when no provider is configured, and send()
 * never silently drops a message. Replace with a real gateway adapter before
 * enabling SMS in production.
 */
@Component
@Profile("prod")
public class ProdSmsSender implements SmsSender {

    public ProdSmsSender(@Value("${app.notifications.sms.provider:}") String provider) {
        if (provider == null || provider.isBlank()) {
            throw new IllegalStateException("SMS provider not configured — set app.notifications.sms.provider");
        }
    }

    @Override
    public void send(String to, String message) {
        throw new IllegalStateException("SMS provider not configured — set app.notifications.sms.provider");
    }
}
