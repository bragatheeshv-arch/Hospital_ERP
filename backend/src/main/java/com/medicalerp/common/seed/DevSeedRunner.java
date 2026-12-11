package com.medicalerp.common.seed;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.Comparator;
import java.util.List;

/**
 * Runs every DevSeedStep in order on a dev-profile startup. Production
 * profile never loads this component, so demo accounts cannot appear there.
 */
@Component
@Profile("dev")
public class DevSeedRunner implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(DevSeedRunner.class);

    private final List<DevSeedStep> steps;
    private final boolean enabled;

    public DevSeedRunner(List<DevSeedStep> steps,
                         @Value("${app.seed.enabled:true}") boolean enabled) {
        this.steps = steps.stream()
                .sorted(Comparator.comparingInt(s -> orderOf(s)))
                .toList();
        this.enabled = enabled;
    }

    private int orderOf(DevSeedStep step) {
        org.springframework.core.annotation.Order order =
                org.springframework.aop.support.AopUtils.getTargetClass(step)
                        .getAnnotation(org.springframework.core.annotation.Order.class);
        return order == null ? 1000 : order.value();
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (!enabled || steps.isEmpty()) return;
        log.info("Running {} development seed steps", steps.size());
        for (DevSeedStep step : steps) {
            try {
                step.seed();
                log.info("Seed step {} completed", step.getClass().getSimpleName());
            } catch (RuntimeException ex) {
                log.warn("Seed step {} skipped: {}", step.getClass().getSimpleName(), ex.getMessage());
            }
        }
    }
}
