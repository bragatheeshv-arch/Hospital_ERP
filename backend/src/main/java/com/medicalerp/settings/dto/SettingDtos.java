package com.medicalerp.settings.dto;

import jakarta.validation.constraints.Size;

/**
 * System setting contracts. Scope is the pair (organizationId, settingKey);
 * organizationId is null for platform defaults that every organization inherits.
 */
public final class SettingDtos {
    private SettingDtos() {}

    public record SettingDto(
            String key,
            String value,
            String description,
            Long organizationId,
            boolean platformDefault
    ) {}

    public record UpdateSettingRequest(
            @Size(max = 2000) String value,
            @Size(max = 250) String description,
            Boolean platformDefault
    ) {}
}
