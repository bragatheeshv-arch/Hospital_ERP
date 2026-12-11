package com.medicalerp.document.controller;

import com.medicalerp.common.response.ApiResponse;
import com.medicalerp.common.response.PageResponse;
import com.medicalerp.document.dto.DocumentDtos;
import com.medicalerp.document.service.DocumentService;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;

/**
 * Document endpoints. There is deliberately no static/public file route: bytes
 * leave the server only through GET /{id}/download, which applies both the
 * DOCUMENT_READ permission and tenant/branch checks inside DocumentService.
 */
@RestController
@RequestMapping("/api/v1/documents")
public class DocumentController {

    private final DocumentService documentService;

    public DocumentController(DocumentService documentService) {
        this.documentService = documentService;
    }

    @PostMapping
    @PreAuthorize("hasAuthority(T(com.medicalerp.role.entity.Permissions).DOCUMENT_WRITE)")
    public ApiResponse<DocumentDtos.DocumentDto> upload(
            @RequestParam("file") MultipartFile file,
            @RequestParam("entityType") String entityType,
            @RequestParam(value = "entityId", required = false) Long entityId,
            @RequestParam("category") String category,
            @RequestParam(value = "branchId", required = false) Long branchId) {
        return ApiResponse.ok(documentService.upload(file, entityType, entityId, category, branchId));
    }

    @GetMapping("/{id}/download")
    @PreAuthorize("hasAuthority(T(com.medicalerp.role.entity.Permissions).DOCUMENT_READ)")
    public ResponseEntity<Resource> download(@PathVariable Long id) {
        DocumentDtos.DownloadedDocument document = documentService.download(id);

        MediaType mediaType;
        try {
            mediaType = MediaType.parseMediaType(document.contentType());
        } catch (RuntimeException ex) {
            mediaType = MediaType.APPLICATION_OCTET_STREAM;
        }

        ContentDisposition disposition = ContentDisposition.attachment()
                .filename(document.filename(), StandardCharsets.UTF_8)
                .build();
        ByteArrayResource resource = new ByteArrayResource(document.bytes());

        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .contentType(mediaType)
                .contentLength(resource.contentLength())
                .body(resource);
    }

    @GetMapping
    @PreAuthorize("hasAuthority(T(com.medicalerp.role.entity.Permissions).DOCUMENT_READ)")
    public ApiResponse<PageResponse<DocumentDtos.DocumentDto>> list(
            @RequestParam(value = "entityType", required = false) String entityType,
            @RequestParam(value = "entityId", required = false) Long entityId,
            @RequestParam(value = "branchId", required = false) Long branchId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(documentService.list(entityType, entityId, branchId, page, size));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority(T(com.medicalerp.role.entity.Permissions).DOCUMENT_WRITE)")
    public ApiResponse<Void> delete(@PathVariable Long id) {
        documentService.softDelete(id);
        return ApiResponse.ok();
    }
}
