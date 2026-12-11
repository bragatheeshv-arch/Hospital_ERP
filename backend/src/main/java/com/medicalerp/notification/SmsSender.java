package com.medicalerp.notification;

/**
 * Outbound SMS transport. Same profile contract as {@link EmailSender}: dev
 * logs and discards, prod refuses to operate without a configured provider.
 */
public interface SmsSender {

    void send(String to, String message);
}
