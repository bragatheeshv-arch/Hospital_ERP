package com.medicalerp.settings.service;

import com.medicalerp.common.audit.AuditActions;
import com.medicalerp.common.audit.AuditService;
import com.medicalerp.common.correlation.CorrelationIdFilter;
import com.medicalerp.common.exception.ApiException;
import com.medicalerp.role.entity.RoleCodes;
import com.medicalerp.security.SecurityUtils;
import com.medicalerp.security.UserPrincipal;
import com.medicalerp.settings.dto.SettingDtos.SettingDto;
import com.medicalerp.settings.dto.SettingDtos.UpdateSettingRequest;
import com.medicalerp.settings.entity.SystemSetting;
import com.medicalerp.settings.repository.SystemSettingRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Settings live at (organizationId, settingKey). organizationId may be null,
 * which is the platform-default scope inherited by every organization; an
 * organization row with the same key overrides the platform value.
 */
@Service
public class SettingsService {

    private final SystemSettingRepository settingRepository;
    private final AuditService auditService;

    public SettingsService(SystemSettingRepository settingRepository, AuditService auditService) {
        this.settingRepository = settingRepository;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public List<SettingDto> list() {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        Map<String, SystemSetting> merged = new TreeMap<>();
        for (SystemSetting setting : settingRepository.findByOrganizationIdIsNull()) {
            merged.put(setting.getSettingKey(), setting);
        }
        for (SystemSetting setting : settingRepository.findByOrganizationId(principal.getOrganizationId())) {
            merged.put(setting.getSettingKey(), setting);
        }
        return merged.values().stream().map(this::toDto).toList();
    }

    @Transactional
    public SettingDto update(String key, UpdateSettingRequest request) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        String settingKey = normalizeKey(key);
        boolean platformDefault = Boolean.TRUE.equals(request.platformDefault());
        if (platformDefault && !principal.hasRole(RoleCodes.SUPER_ADMIN)) {
            throw ApiException.denied("Only a super administrator may write platform-default settings");
        }
        Long organizationId = platformDefault ? null : principal.getOrganizationId();

        SystemSetting setting = findSetting(organizationId, settingKey);
        if (setting == null) {
            setting = new SystemSetting();
            setting.setOrganizationId(organizationId);
            setting.setSettingKey(settingKey);
        }
        setting.setSettingValue(request.value());
        if (request.description() != null) {
            setting.setDescription(request.description());
        }
        SystemSetting saved = settingRepository.save(setting);

        recordAudit(organizationId, AuditActions.SETTING_UPDATED, saved.getId(),
                "key=" + settingKey + ", scope=" + (organizationId == null ? "PLATFORM" : "ORGANIZATION"));
        return toDto(saved);
    }

    private SystemSetting findSetting(Long organizationId, String settingKey) {
        if (organizationId == null) {
            return settingRepository.findByOrganizationIdIsNull().stream()
                    .filter(setting -> setting.getSettingKey().equalsIgnoreCase(settingKey))
                    .findFirst()
                    .orElse(null);
        }
        return settingRepository.findByOrganizationIdAndSettingKey(organizationId, settingKey).orElse(null);
    }

    private static String normalizeKey(String key) {
        String normalized = key == null ? "" : key.trim();
        if (normalized.isEmpty()) {
            throw ApiException.badRequest("Setting key is required");
        }
        if (normalized.length() > 120) {
            throw ApiException.badRequest("Setting key must be 120 characters or fewer");
        }
        return normalized;
    }

    private SettingDto toDto(SystemSetting setting) {
        return new SettingDto(
                setting.getSettingKey(),
                setting.getSettingValue(),
                setting.getDescription(),
                setting.getOrganizationId(),
                setting.getOrganizationId() == null
        );
    }

    private void recordAudit(Long organizationId, String action, Long entityId, String details) {
        UserPrincipal principal = SecurityUtils.currentPrincipal();
        auditService.record(new AuditService.AuditEntry(
                organizationId,
                null,
                principal.getUserId(),
                principal.getEmail(),
                action,
                "system_setting",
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
