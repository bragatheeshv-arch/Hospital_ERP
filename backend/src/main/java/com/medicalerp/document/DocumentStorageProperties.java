package com.medicalerp.document;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/**
 * Binds {@code app.documents.*} from application yml. Defaults mirror
 * application.yml so a missing block still yields a working local setup.
 */
@Component
@ConfigurationProperties(prefix = "app.documents")
public class DocumentStorageProperties {

    /** Directory that holds document bytes. Must be writable by the service account. */
    private String storageRoot = "./storage/documents";

    /** Hard per-file limit enforced before anything touches disk. */
    private long maxSizeBytes = 20L * 1024 * 1024;

    /** Allow-list of declared content types; anything else is rejected with 415. */
    private List<String> allowedContentTypes = new ArrayList<>(List.of(
            "application/pdf",
            "image/png",
            "image/jpeg",
            "image/webp",
            "text/plain"
    ));

    public String getStorageRoot() { return storageRoot; }
    public void setStorageRoot(String storageRoot) { this.storageRoot = storageRoot; }
    public long getMaxSizeBytes() { return maxSizeBytes; }
    public void setMaxSizeBytes(long maxSizeBytes) { this.maxSizeBytes = maxSizeBytes; }
    public List<String> getAllowedContentTypes() { return allowedContentTypes; }
    public void setAllowedContentTypes(List<String> allowedContentTypes) { this.allowedContentTypes = allowedContentTypes; }
}
