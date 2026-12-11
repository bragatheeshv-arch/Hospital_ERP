package com.medicalerp.laboratory.entity;

import java.util.EnumSet;
import java.util.Set;

/**
 * Laboratory request and line-item lifecycle. The transition graph is strict:
 * REQUESTED -> SAMPLE_COLLECTED -> PROCESSING -> COMPLETED -> VERIFIED -> RELEASED,
 * plus CANCELLED from any non-terminal state.
 */
public enum LabStatus {
    REQUESTED,
    SAMPLE_COLLECTED,
    PROCESSING,
    COMPLETED,
    VERIFIED,
    RELEASED,
    CANCELLED;

    private static final Set<LabStatus> TERMINAL = EnumSet.of(RELEASED, CANCELLED);
    private static final Set<LabStatus> REPORTED = EnumSet.of(VERIFIED, RELEASED);

    public boolean isTerminal() {
        return TERMINAL.contains(this);
    }

    /** True once a clinician has signed off; results must never change again. */
    public boolean isReported() {
        return REPORTED.contains(this);
    }

    public boolean canEnterResults() {
        return this == SAMPLE_COLLECTED || this == PROCESSING;
    }
}
