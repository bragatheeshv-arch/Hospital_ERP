package com.medicalerp.notification;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * Development-only email transport. This bean is intentionally NON-OPERATIONAL:
 * it never opens a connection to a mail server, so local and test workflows can
 * never contact a real recipient. Every call is logged and discarded.
 *
 * Replaced by {@link ProdEmailSender} when the "prod" profile is active.
 */
@Component
@Profile("!prod")
public class DevEmailSender implements EmailSender {

    private static final Logger log = LoggerFactory.getLogger(DevEmailSender.class);

    @Override
    public void send(String to, String subject, String body) {
        log.info("DEVELOPMENT MODE: email not sent to={} subject={}", to, subject);
    }
}
