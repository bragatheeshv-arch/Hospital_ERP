package com.medicalerp.document.service;

/**
 * Storage abstraction for document bytes. Implementations own filename
 * generation, validation and integrity hashing; callers only deal with opaque
 * storage keys.
 */
public interface DocumentStorageService {

    /**
     * Validates and persists the content, returning the server-generated key and
     * the SHA-256 of exactly the bytes written.
     *
     * @param content          raw bytes from the upload, must be non-empty
     * @param originalFilename client filename, used only for extension fallback
     * @param contentType      declared content type, validated against the allow-list
     */
    StoredDocument store(byte[] content, String originalFilename, String contentType);

    byte[] read(String storageKey);

    void delete(String storageKey);

    /** Result of a successful write; contentType is the normalized value that was validated. */
    record StoredDocument(String storageKey, String contentType, long sizeBytes, String sha256) {}
}
