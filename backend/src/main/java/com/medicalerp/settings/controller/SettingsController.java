package com.medicalerp.settings.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.role.entity.Permissions;
import com.medicalerp.settings.dto.SettingDtos.SettingDto;
import com.medicalerp.settings.dto.SettingDtos.UpdateSettingRequest;
import com.medicalerp.settings.service.SettingsService;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/settings")
public class SettingsController {

    private final SettingsService settingsService;

    public SettingsController(SettingsService settingsService) {
        this.settingsService = settingsService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('" + Permissions.SETTINGS_READ + "')")
    public ApiResponse<List<SettingDto>> list() {
        return ApiResponse.ok(settingsService.list());
    }

    @PutMapping("/{key}")
    @PreAuthorize("hasAuthority('" + Permissions.SETTINGS_WRITE + "')")
    public ApiResponse<SettingDto> update(@PathVariable String key,
                                          @Valid @RequestBody UpdateSettingRequest request) {
        return ApiResponse.ok(settingsService.update(key, request));
    }
}
