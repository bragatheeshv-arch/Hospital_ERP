package com.medicalerp.appointment.entity;

import java.util.List;

/**
 * Appointment lifecycle. Linear path plus two escape hatches:
 * SCHEDULED -> CONFIRMED -> CHECKED_IN -> IN_PROGRESS -> COMPLETED.
 * CANCELLED and NO_SHOW may be entered from any non-terminal state; terminal
 * states are frozen. The same rule is enforced by the service layer.
 */
public enum AppointmentStatus {
    SCHEDULED,
    CONFIRMED,
    CHECKED_IN,
    IN_PROGRESS,
    COMPLETED,
    CANCELLED,
    NO_SHOW;

    /** Statuses that still occupy the doctor's slot. */
    public static final List<AppointmentStatus> BLOCKING = List.of(
            SCHEDULED, CONFIRMED, CHECKED_IN, IN_PROGRESS);

    public boolean isTerminal() {
        return this == COMPLETED || this == CANCELLED || this == NO_SHOW;
    }

    public boolean canTransitionTo(AppointmentStatus target) {
        if (target == null || target == this) {
            return false;
        }
        return switch (this) {
            case SCHEDULED -> target == CONFIRMED || target == CANCELLED || target == NO_SHOW;
            case CONFIRMED -> target == CHECKED_IN || target == CANCELLED || target == NO_SHOW;
            case CHECKED_IN -> target == IN_PROGRESS || target == CANCELLED || target == NO_SHOW;
            case IN_PROGRESS -> target == COMPLETED || target == CANCELLED || target == NO_SHOW;
            case COMPLETED, CANCELLED, NO_SHOW -> false;
        };
    }
}
