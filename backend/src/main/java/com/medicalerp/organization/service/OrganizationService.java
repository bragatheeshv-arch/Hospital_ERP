package com.medicalerp.organization.service;

import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.organization.dto.OrganizationDtos.CreateOrganizationRequest;
import com.medicalerp.organization.dto.OrganizationDtos.OrganizationDto;
import com.medicalerp.organization.dto.OrganizationDtos.UpdateOrganizationRequest;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.List;
import java.util.Locale;

@Service
public class OrganizationService {

    /**
     * AuditActions has no organization constants and the kernel is read-only for
     * this lane, so these two canonical names are used verbatim until one is added.
     */
    private static final String ACTION_ORGANIZATION_CREATED = "ORGANIZATION_CREATED";
    private static final String ACTION_ORGANIZATION_UPDATED = "ORGANIZATION_UPDATED";

    private final OrganizationRepository organizationRepository;
    private final AuditService auditService;

    public OrganizationService(OrganizationRepository organizationRepository, AuditService auditService) {
        this.organizationRepository = organizationRepository;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public OrganizationDto current() {
        Organization organization = organizationRepository.findById(SecurityUtils.currentOrgId())
                .orElseThrow(() -> ApiException.notFound("Organization"));
        return toDto(organization);
    }

    @Transactional(readOnly = true)
    public List<OrganizationDto> list() {
        if (SecurityUtils.isSuperAdmin()) {
            return organizationRepository.findAll(Sort.by(Sort.Direction.ASC, "name"))
                    .stream().map(this::toDto).toList();
        }
        Organization organization = organizationRepository.findById(SecurityUtils.currentOrgId())
                .orElseThrow(() -> ApiException.notFound("Organization"));
        SecurityUtils.assertOrganizationAccess(organization.getId());
        return List.of(toDto(organization));
    }

    @Transactional(readOnly = true)
    public OrganizationDto get(Long id) {
        SecurityUtils.assertOrganizationAccess(id);
        return toDto(find(id));
    }

    @Transactional
    public OrganizationDto create(CreateOrganizationRequest request) {
        if (!SecurityUtils.isSuperAdmin()) {
            throw ApiException.denied("Only a super administrator may create organizations");
        }
        String code = request.code().trim().toUpperCase(Locale.ROOT);
        if (organizationRepository.existsByCode(code)) {
            throw ApiException.conflict("Organization code already exists: " + code);
        }
        Organization organization = new Organization();
        organization.setCode(code);
        organization.setName(request.name().trim());
        organization.setLegalName(request.legalName());
        organization.setContactEmail(request.contactEmail());
        organization.setContactPhone(request.contactPhone());
        organization.setAddress(request.address());
        organization.setCity(request.city());
        organization.setState(request.state());
        organization.setPostalCode(request.postalCode());
        organization.setCountry(request.country());
        organization.setCurrency(currencyOrDefault(request.currency()));
        organization.setTimezone(textOrDefault(request.timezone(), "UTC"));
        organization.setActive(true);
        Organization saved = organizationRepository.save(organization);

        recordAudit(saved.getId(), ACTION_ORGANIZATION_CREATED, "organization", saved.getId(),
                "code=" + saved.getCode() + ", name=" + saved.getName());
        return toDto(saved);
    }

    @Transactional
    public OrganizationDto update(Long id, UpdateOrganizationRequest request) {
        SecurityUtils.assertOrganizationAccess(id);
        Organization organization = find(id);

        if (request.active() != null && request.active() != organization.isActive()
                && !SecurityUtils.isSuperAdmin()) {
            throw ApiException.denied("Only a super administrator may change organization status");
        }

        organization.setName(request.name().trim());
        organization.setLegalName(request.legalName());
        organization.setContactEmail(request.contactEmail());
        organization.setContactPhone(request.contactPhone());
        organization.setAddress(request.address());
        organization.setCity(request.city());
        organization.setState(request.state());
        organization.setPostalCode(request.postalCode());
        organization.setCountry(request.country());
        organization.setCurrency(currencyOrDefault(request.currency()));
        organization.setTimezone(textOrDefault(request.timezone(), organization.getTimezone()));
        if (request.active() != null) {
            organization.setActive(request.active());
        }
        Organization saved = organizationRepository.save(organization);

        recordAudit(saved.getId(), ACTION_ORGANIZATION_UPDATED, "organization", saved.getId(),
                "code=" + saved.getCode() + ", active=" + saved.isActive());
        return toDto(saved);
    }

    private Organization find(Long id) {
        return organizationRepository.findById(id).orElseThrow(() -> ApiException.notFound("Organization"));
    }

    private OrganizationDto toDto(Organization organization) {
        return new OrganizationDto(
                organization.getId(),
                organization.getName(),
                organization.getCode(),
                organization.getLegalName(),
                organization.getContactEmail(),
                organization.getContactPhone(),
                organization.getAddress(),
                organization.getCity(),
                organization.getState(),
                organization.getPostalCode(),
                organization.getCountry(),
                organization.getCurrency(),
                organization.getTimezone(),
                organization.isActive(),
                organization.getCreatedAt()
        );
    }

    private static String currencyOrDefault(String currency) {
        return textOrDefault(currency, "USD").toUpperCase(Locale.ROOT);
    }

    private static String textOrDefault(String value, String fallback) {
        return value == null || value.isBlank() ? fallback : value.trim();
    }

    private void recordAudit(Long organizationId, String action, String entityType, Long entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                organizationId,
                null,
                principal.getUserId(),
                principal.getEmail(),
                action,
                entityType,
                entityId == null ? null : String.valueOf(entityId),
                details,
                CorrelationIdFilter.current(),
                currentIp()
        ));
    }

    private static String currentIp() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (attributes instanceof ServletRequestAttributes servlet) {
            return servlet.getRequest().getRemoteAddr();
        }
        return null;
    }
}
