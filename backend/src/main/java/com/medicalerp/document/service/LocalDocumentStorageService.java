package com.medicalerp.document.service;

import com.medicalerp.common.exception.ApiException;
import com.medicalerp.common.exception.ErrorCode;
import com.medicalerp.document.DocumentStorageProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Filesystem-backed document storage.
 *
 * Security posture:
 * - storage keys are server-generated (UUID + canonical extension), never user input;
 * - every resolved path is re-checked to stay directly inside the storage root;
 * - declared content type must be on the allow-list AND match the magic bytes for
 *   PDF / PNG / JPEG (plus WebP, and a binary check for plain text);
 * - empty files and oversized files are rejected before disk I/O.
 */
@Service
public class LocalDocumentStorageService implements DocumentStorageService {

    private static final Logger log = LoggerFactory.getLogger(LocalDocumentStorageService.class);

    private static final Pattern SAFE_EXTENSION = Pattern.compile("^[a-z0-9]{1,10}$");

    private static final Map<String, String> CANONICAL_EXTENSIONS = Map.of(
            "application/pdf", "pdf",
            "image/png", "png",
            "image/jpeg", "jpg",
            "image/webp", "webp",
            "text/plain", "txt"
    );

    private final Set<String> allowedContentTypes;
    private final long maxSizeBytes;
    private final Path root;

    public LocalDocumentStorageService(DocumentStorageProperties properties) {
        List<String> configured = properties.getAllowedContentTypes();
        this.allowedContentTypes = (configured == null ? List.<String>of() : configured).stream()
                .filter(Objects::nonNull)
                .map(LocalDocumentStorageService::normalizeContentType)
                .filter(type -> !type.isBlank())
                .collect(Collectors.toUnmodifiableSet());
        this.maxSizeBytes = properties.getMaxSizeBytes();
        this.root = Paths.get(properties.getStorageRoot()).toAbsolutePath().normalize();
        try {
            Files.createDirectories(root);
        } catch (IOException ex) {
            throw new IllegalStateException("Cannot create document storage root " + root, ex);
        }
    }

    @Override
    public StoredDocument store(byte[] content, String originalFilename, String contentType) {
        if (content == null || content.length == 0) {
            throw ApiException.badRequest("Uploaded file is empty");
        }
        if (content.length > maxSizeBytes) {
            throw new ApiException(ErrorCode.FILE_TOO_LARGE, HttpStatus.PAYLOAD_TOO_LARGE,
                    "File exceeds the maximum allowed size of " + maxSizeBytes + " bytes");
        }
        validateFilename(originalFilename);

        String type = normalizeContentType(contentType);
        if (type.isBlank() || !allowedContentTypes.contains(type)) {
            throw new ApiException(ErrorCode.UNSUPPORTED_FILE_TYPE, HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                    "Content type " + (type.isBlank() ? "(missing)" : type) + " is not allowed");
        }
        if (!matchesMagicBytes(type, content)) {
            throw new ApiException(ErrorCode.UNSUPPORTED_FILE_TYPE, HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                    "File content does not match the declared content type " + type);
        }

        String storageKey = UUID.randomUUID() + "." + extensionFor(type, originalFilename);
        Path target = resolveStoragePath(storageKey);
        try {
            Files.write(target, content, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to store document under key " + storageKey, ex);
        }
        log.debug("Stored document key={} type={} bytes={}", storageKey, type, content.length);
        return new StoredDocument(storageKey, type, content.length, sha256Hex(content));
    }

    @Override
    public byte[] read(String storageKey) {
        Path path = resolveStoragePath(storageKey);
        if (!Files.isRegularFile(path)) {
            throw ApiException.notFound("Stored document");
        }
        try {
            return Files.readAllBytes(path);
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to read stored document under key " + storageKey, ex);
        }
    }

    @Override
    public void delete(String storageKey) {
        Path path = resolveStoragePath(storageKey);
        try {
            Files.deleteIfExists(path);
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to delete stored document under key " + storageKey, ex);
        }
    }

    private static void validateFilename(String originalFilename) {
        if (originalFilename == null || originalFilename.isBlank()) {
            throw ApiException.badRequest("Filename is required");
        }
        String name = originalFilename.strip();
        if (name.contains("/") || name.contains("\\") || name.contains("\0")) {
            throw ApiException.badRequest("Filename must not contain path separators");
        }
        if (name.equals(".") || name.equals("..") || name.contains("..")) {
            throw ApiException.badRequest("Filename must not contain relative path components");
        }
    }

    private static String normalizeContentType(String contentType) {
        if (contentType == null) return "";
        int parameterIndex = contentType.indexOf(';');
        String base = parameterIndex >= 0 ? contentType.substring(0, parameterIndex) : contentType;
        return base.strip().toLowerCase(Locale.ROOT);
    }

    /** Extension is derived from the validated content type first; the filename is only a fallback. */
    private static String extensionFor(String contentType, String originalFilename) {
        String canonical = CANONICAL_EXTENSIONS.get(contentType);
        if (canonical != null) {
            return canonical;
        }
        int dot = originalFilename.lastIndexOf('.');
        if (dot >= 0 && dot < originalFilename.length() - 1) {
            String candidate = originalFilename.substring(dot + 1).toLowerCase(Locale.ROOT);
            if (SAFE_EXTENSION.matcher(candidate).matches()) {
                return candidate;
            }
        }
        return "bin";
    }

    private static boolean matchesMagicBytes(String contentType, byte[] content) {
        return switch (contentType) {
            case "application/pdf" -> hasPrefix(content, new byte[]{0x25, 0x50, 0x44, 0x46}); // %PDF
            case "image/png" -> hasPrefix(content,
                    new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A});
            case "image/jpeg" -> content.length >= 3
                    && (content[0] & 0xFF) == 0xFF
                    && (content[1] & 0xFF) == 0xD8
                    && (content[2] & 0xFF) == 0xFF;
            case "image/webp" -> content.length >= 12
                    && matchesAscii(content, 0, "RIFF")
                    && matchesAscii(content, 8, "WEBP");
            case "text/plain" -> !containsNulByte(content, 512);
            default -> true;
        };
    }

    private static boolean hasPrefix(byte[] content, byte[] prefix) {
        if (content.length < prefix.length) return false;
        for (int i = 0; i < prefix.length; i++) {
            if (content[i] != prefix[i]) return false;
        }
        return true;
    }

    private static boolean matchesAscii(byte[] content, int offset, String expected) {
        if (content.length < offset + expected.length()) return false;
        for (int i = 0; i < expected.length(); i++) {
            if (content[offset + i] != (byte) expected.charAt(i)) return false;
        }
        return true;
    }

    private static boolean containsNulByte(byte[] content, int limit) {
        int max = Math.min(content.length, limit);
        for (int i = 0; i < max; i++) {
            if (content[i] == 0) return true;
        }
        return false;
    }

    /**
     * Resolves a storage key to a path and proves the result is a direct child of
     * the storage root. Rejects separators and relative components outright, so
     * even a corrupted database key cannot escape the root.
     */
    private Path resolveStoragePath(String storageKey) {
        if (storageKey == null || storageKey.isBlank()) {
            throw ApiException.badRequest("Storage key is required");
        }
        if (storageKey.contains("/") || storageKey.contains("\\") || storageKey.contains("\0")
                || storageKey.equals(".") || storageKey.equals("..") || storageKey.contains("..")) {
            throw ApiException.badRequest("Invalid storage key");
        }
        Path candidate = root.resolve(storageKey).normalize();
        if (!candidate.startsWith(root) || candidate.getParent() == null || !candidate.getParent().equals(root)) {
            throw ApiException.badRequest("Invalid storage key");
        }
        return candidate;
    }

    private static String sha256Hex(byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 digest unavailable", ex);
        }
    }
}
