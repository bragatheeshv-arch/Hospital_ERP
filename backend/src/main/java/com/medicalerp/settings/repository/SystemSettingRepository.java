package com.medicalerp.settings.repository;

import com.medicalerp.settings.entity.SystemSetting;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface SystemSettingRepository extends JpaRepository<SystemSetting, Long> {
    List<SystemSetting> findByOrganizationId(Long organizationId);
    List<SystemSetting> findByOrganizationIdIsNull();
    Optional<SystemSetting> findByOrganizationIdAndSettingKey(Long organizationId, String settingKey);
}
