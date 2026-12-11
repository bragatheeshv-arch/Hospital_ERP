package com.medicalerp.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;

/**
 * Issues and validates short-lived access tokens. Refresh tokens are opaque, DB-backed
 * (issued by AuthService, carried in the httpOnly refresh cookie) and never signed here.
 *
 * <p>Secret handling ({@code app.security.jwt.secret}, env {@code JWT_SECRET}) is
 * deterministic, in this order:
 * <ol>
 *   <li>If the trimmed value is <em>canonical</em> standard Base64 (padded, and re-encoding
 *       the decoded bytes reproduces the input exactly) and decodes to at least 32 bytes,
 *       the decoded bytes are the HMAC key. This is the recommended form, e.g.
 *       {@code openssl rand -base64 48}.</li>
 *   <li>Otherwise the value's raw UTF-8 bytes are the key, with a startup {@code WARN}.
 *       Note a raw secret that happens to be canonical Base64 decoding to &ge;32 bytes
 *       will be decoded under rule&nbsp;1 — the startup log line states which mode was
 *       selected (never the secret itself).</li>
 *   <li>If neither interpretation yields at least 32 bytes (256 bits), startup fails
 *       with {@link IllegalStateException}.</li>
 * </ol>
 * Changing the interpretation rotates the signing key and invalidates outstanding
 * access tokens (refresh tokens are unaffected: they are opaque and DB-backed).
 * Only standard (not URL-safe) Base64 is recognised; URL-safe input falls back to
 * rule&nbsp;2, so generate secrets with a standard Base64 encoder.
 */
@Service
public class JwtService {

    private static final int MIN_KEY_BYTES = 32; // 256 bits, HS256 minimum

    private static final Logger log = LoggerFactory.getLogger(JwtService.class);

    private final SecretKey key;
    private final Duration accessTtl;
    private final String issuer = "medical-erp";

    public JwtService(@Value("${app.security.jwt.secret}") String secret,
                      @Value("${app.security.jwt.access-token-ttl}") Duration accessTtl) {
        this.key = Keys.hmacShaKeyFor(resolveKeyBytes(secret));
        this.accessTtl = accessTtl;
    }

    /**
     * @return the raw HMAC key bytes for a configured secret, per the class-level rules.
     * @throws IllegalStateException when no interpretation reaches {@link #MIN_KEY_BYTES}
     */
    static byte[] resolveKeyBytes(String secret) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalStateException("JWT secret is not configured: set app.security.jwt.secret "
                    + "(env JWT_SECRET) to a Base64-encoded HMAC-SHA256 key decoding to at least "
                    + MIN_KEY_BYTES + " bytes (256 bits), e.g. `openssl rand -base64 48`.");
        }
        String candidate = secret.trim();

        byte[] decoded = tryDecodeCanonicalBase64(candidate);
        if (decoded != null && decoded.length >= MIN_KEY_BYTES) {
            log.info("JWT secret: using Base64-decoded HMAC key ({} decoded bytes).", decoded.length);
            return decoded;
        }

        byte[] utf8 = candidate.getBytes(StandardCharsets.UTF_8);
        if (utf8.length >= MIN_KEY_BYTES) {
            log.warn("JWT secret is not canonical Base64 decoding to >= " + MIN_KEY_BYTES
                    + " bytes; using its " + utf8.length + " raw UTF-8 bytes as the HMAC key. "
                    + "Set JWT_SECRET to standard Base64 (`openssl rand -base64 48`) for the "
                    + "documented form. Changing the secret format rotates the signing key and "
                    + "invalidates outstanding access tokens.");
            return utf8;
        }

        throw new IllegalStateException("JWT secret too short: app.security.jwt.secret (env JWT_SECRET) "
                + "must provide at least " + MIN_KEY_BYTES + " bytes (256 bits) — got "
                + (decoded != null ? decoded.length + " Base64-decoded bytes / " : "")
                + utf8.length + " UTF-8 bytes. Generate one with `openssl rand -base64 48`.");
    }

    /** @return decoded bytes iff {@code value} is padded canonical standard Base64, else null. */
    private static byte[] tryDecodeCanonicalBase64(String value) {
        // Canonical padded Base64 has length divisible by 4; reject anything else up front
        // so arbitrary passphrases are not silently misread as encoded keys.
        if (value.length() % 4 != 0) {
            return null;
        }
        try {
            byte[] decoded = Base64.getDecoder().decode(value);
            // Re-encoding must reproduce the input exactly (rejects non-canonical trailing bits).
            if (!Base64.getEncoder().encodeToString(decoded).equals(value)) {
                return null;
            }
            return decoded;
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    public String issueAccessToken(UserPrincipal principal) {
        Instant now = Instant.now();
        return Jwts.builder()
                .issuer(issuer)
                .subject(principal.getEmail())
                .claim("uid", principal.getUserId())
                .claim("org", principal.getOrganizationId())
                .claim("roles", principal.getRoleCodes())
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plus(accessTtl)))
                .signWith(key)
                .compact();
    }

    public Duration getAccessTtl() { return accessTtl; }

    /** @return subject email, or null when the token is invalid/expired. */
    public String parseSubject(String token) {
        try {
            Claims claims = Jwts.parser().verifyWith(key).requireIssuer(issuer).build()
                    .parseSignedClaims(token).getPayload();
            return claims.getSubject();
        } catch (JwtException | IllegalArgumentException ex) {
            return null;
        }
    }
}
