package com.medicalerp.notification;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * Development-only SMS transport. Intentionally NON-OPERATIONAL: nothing is
 * sent to a carrier, the payload is logged and dropped.
 *
 * Replaced by {@link ProdSmsSender} when the "prod" profile is active.
 */
@Component
@Profile("!prod")
public class DevSmsSender implements SmsSender {

    private static final Logger log = LoggerFactory.getLogger(DevSmsSender.class);

    @Override
    public void send(String to, String message) {
        log.info("DEVELOPMENT MODE: SMS not sent to={} length={}", to, message == null ? 0 : message.length());
    }
}
