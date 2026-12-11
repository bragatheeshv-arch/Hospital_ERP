package com.medicalerp.common;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medicalerp.common.response.ApiResponse;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The {@link ApiResponse} envelope every controller returns, asserted
 * directly (unit level) plus through Jackson serialisation configured the
 * way application.yml configures Spring's mapper
 * ({@code default-property-inclusion: non_null} — null data/error are
 * omitted from the wire body the frontend reads). MockMvc coverage of the
 * same envelope on a real endpoint lives in PermissionEnforcementTest
 * (200/403/401 shapes).
 */
class ApiEnvelopeTest {

    private final ObjectMapper mapper = new ObjectMapper()
            .findAndRegisterModules()
            .setSerializationInclusion(JsonInclude.Include.NON_NULL);

    @Test
    void okWithData() throws Exception {
        ApiResponse<String> response = ApiResponse.ok("payload");

        assertTrue(response.isSuccess());
        assertEquals("payload", response.getData());
        assertNull(response.getError());
        assertNotNull(response.getTimestamp());

        String json = mapper.writeValueAsString(response);
        assertThat(json).contains("\"success\":true");
        assertThat(json).contains("\"data\":\"payload\"");
        assertThat(json).contains("\"timestamp\"");
        assertThat(json).doesNotContain("\"error\"");
    }

    @Test
    void okWithoutData() {
        ApiResponse<Void> response = ApiResponse.ok();

        assertTrue(response.isSuccess());
        assertNull(response.getData());
        assertNull(response.getError());
        assertNotNull(response.getTimestamp());
    }

    @Test
    void errorWithoutFieldErrors() throws Exception {
        ApiResponse<Object> response = ApiResponse.error("NOT_FOUND", "Patient not found");

        assertThat(response.isSuccess()).isFalse();
        assertNull(response.getData());
        assertNotNull(response.getError());
        assertEquals("NOT_FOUND", response.getError().code());
        assertEquals("Patient not found", response.getError().message());
        assertNull(response.getError().fieldErrors());

        String json = mapper.writeValueAsString(response);
        assertThat(json).contains("\"success\":false");
        assertThat(json).contains("\"error\":{\"code\":\"NOT_FOUND\",\"message\":\"Patient not found\"");
        assertThat(json).doesNotContain("\"data\"");
    }

    @Test
    void errorWithFieldErrors() {
        Map<String, String> fieldErrors = Map.of("email", "must be a well-formed email address");
        ApiResponse<Object> response = ApiResponse.error("VALIDATION_FAILED", "Validation failed", fieldErrors);

        assertThat(response.isSuccess()).isFalse();
        assertNull(response.getData());
        assertEquals("VALIDATION_FAILED", response.getError().code());
        assertEquals(fieldErrors, response.getError().fieldErrors());
        assertEquals("must be a well-formed email address",
                response.getError().fieldErrors().get("email"));
    }
}
