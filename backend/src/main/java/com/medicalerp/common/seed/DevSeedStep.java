package com.medicalerp.common.seed;

/**
 * Contract for development-only seed steps. Each module contributes one bean,
 * ordered by @Order so foreign-key dependencies are satisfied. Beans only run
 * with the dev profile and app.seed.enabled=true.
 */
public interface DevSeedStep {
    void seed();
}
