package com.medicalerp.organization.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/** Request/response contracts for the organization module. */
public final class OrganizationDtos {
    private OrganizationDtos() {}

    public record OrganizationDto(
            Long id,
            String name,
            String code,
            String legalName,
            String contactEmail,
            String contactPhone,
            String address,
            String city,
            String state,
            String postalCode,
            String country,
            String currency,
            String timezone,
            boolean active,
            Instant createdAt
    ) {}

    public record CreateOrganizationRequest(
            @NotBlank @Size(max = 200) String name,
            @NotBlank @Size(max = 40) String code,
            @Size(max = 250) String legalName,
            @Email @Size(max = 160) String contactEmail,
            @Size(max = 40) String contactPhone,
            @Size(max = 400) String address,
            @Size(max = 100) String city,
            @Size(max = 100) String state,
            @Size(max = 20) String postalCode,
            @Size(max = 100) String country,
            @Size(min = 3, max = 3) String currency,
            @Size(max = 60) String timezone
    ) {}

    public record UpdateOrganizationRequest(
            @NotBlank @Size(max = 200) String name,
            @Size(max = 250) String legalName,
            @Email @Size(max = 160) String contactEmail,
            @Size(max = 40) String contactPhone,
            @Size(max = 400) String address,
            @Size(max = 100) String city,
            @Size(max = 100) String state,
            @Size(max = 20) String postalCode,
            @Size(max = 100) String country,
            @Size(min = 3, max = 3) String currency,
            @Size(max = 60) String timezone,
            Boolean active
    ) {}
}
