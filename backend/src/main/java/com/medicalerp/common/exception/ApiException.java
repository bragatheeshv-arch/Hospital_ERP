package com.medicalerp.common.exception;

import org.springframework.http.HttpStatus;

import java.util.Map;

/** Business exception carrying an error code and HTTP status. */
public class ApiException extends RuntimeException {
    private final ErrorCode code;
    private final HttpStatus status;
    private final Map<String, String> fieldErrors;

    public ApiException(ErrorCode code, HttpStatus status, String message) {
        this(code, status, message, null);
    }

    public ApiException(ErrorCode code, HttpStatus status, String message, Map<String, String> fieldErrors) {
        super(message);
        this.code = code;
        this.status = status;
        this.fieldErrors = fieldErrors;
    }

    public static ApiException notFound(String what) {
        return new ApiException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, what + " not found");
    }

    public static ApiException conflict(String message) {
        return new ApiException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, message);
    }

    public static ApiException denied(String message) {
        return new ApiException(ErrorCode.ACCESS_DENIED, HttpStatus.FORBIDDEN, message);
    }

    public static ApiException branchDenied() {
        return new ApiException(ErrorCode.BRANCH_ACCESS_DENIED, HttpStatus.FORBIDDEN,
                "You are not authorized to access this branch's records");
    }

    public static ApiException badRequest(String message) {
        return new ApiException(ErrorCode.BUSINESS_RULE_VIOLATION, HttpStatus.BAD_REQUEST, message);
    }

    public ErrorCode getCode() { return code; }
    public HttpStatus getStatus() { return status; }
    public Map<String, String> getFieldErrors() { return fieldErrors; }
}
