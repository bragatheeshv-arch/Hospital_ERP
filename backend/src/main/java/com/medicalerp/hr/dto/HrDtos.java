package com.medicalerp.hr.dto;

import com.medicalerp.hr.entity.AttendanceStatus;
import com.medicalerp.hr.entity.EmploymentStatus;
import com.medicalerp.hr.entity.LeaveStatus;
import com.medicalerp.hr.entity.LeaveType;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;

/**
 * HR request/response contracts. Nothing here ever exposes an entity.
 * Salary appears only on EmployeeDetailDto and is selected by the service
 * after checking Permissions.SALARY_READ.
 */
public final class HrDtos {

    private HrDtos() {}

    /** Marker for the two employee response shapes. */
    public sealed interface EmployeeView permits EmployeeDto, EmployeeDetailDto {}

    /** Default employee shape — deliberately has no salary field. */
    public record EmployeeDto(
            Long id,
            Long organizationId,
            Long branchId,
            String branchCode,
            String branchName,
            String employeeNumber,
            Long userId,
            String fullName,
            String gender,
            LocalDate dateOfBirth,
            String phone,
            String email,
            Long departmentId,
            String departmentName,
            String designation,
            EmploymentStatus employmentStatus,
            LocalDate joiningDate,
            boolean active
    ) implements EmployeeView {}

    /** Elevated employee shape returned only to callers with SALARY_READ. */
    public record EmployeeDetailDto(
            Long id,
            Long organizationId,
            Long branchId,
            String branchCode,
            String branchName,
            String employeeNumber,
            Long userId,
            String fullName,
            String gender,
            LocalDate dateOfBirth,
            String phone,
            String email,
            Long departmentId,
            String departmentName,
            String designation,
            EmploymentStatus employmentStatus,
            LocalDate joiningDate,
            BigDecimal salary,
            boolean active
    ) implements EmployeeView {}

    public record CreateEmployeeRequest(
            @NotNull Long branchId,
            Long userId,
            @NotBlank @Size(max = 150) String fullName,
            @Size(max = 20) String gender,
            @Past LocalDate dateOfBirth,
            @Size(max = 40) String phone,
            @Email @Size(max = 160) String email,
            Long departmentId,
            @Size(max = 100) String designation,
            EmploymentStatus employmentStatus,
            @NotNull LocalDate joiningDate,
            @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal salary,
            Boolean active
    ) {}

    public record UpdateEmployeeRequest(
            @NotNull Long branchId,
            Long userId,
            @NotBlank @Size(max = 150) String fullName,
            @Size(max = 20) String gender,
            @Past LocalDate dateOfBirth,
            @Size(max = 40) String phone,
            @Email @Size(max = 160) String email,
            Long departmentId,
            @Size(max = 100) String designation,
            EmploymentStatus employmentStatus,
            @NotNull LocalDate joiningDate,
            @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal salary,
            Boolean active
    ) {}

    public record EmployeeStatusRequest(@NotNull EmploymentStatus status) {}

    public record AttendanceDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long employeeId,
            String employeeNumber,
            String employeeName,
            LocalDate attendanceDate,
            LocalTime checkIn,
            LocalTime checkOut,
            AttendanceStatus status,
            String notes
    ) {}

    public record AttendanceRecordRequest(
            @NotNull Long employeeId,
            @NotNull LocalDate date,
            LocalTime checkIn,
            LocalTime checkOut,
            @NotNull AttendanceStatus status,
            @Size(max = 500) String notes
    ) {}

    public record AttendanceBulkRequest(
            @NotEmpty @Size(max = 100) List<@Valid AttendanceRecordRequest> records
    ) {}

    public record AttendanceBulkResult(
            int created,
            int skipped,
            List<AttendanceDto> records
    ) {}

    public record LeaveRequestDto(
            Long id,
            Long organizationId,
            Long branchId,
            Long employeeId,
            String employeeNumber,
            String employeeName,
            LeaveType leaveType,
            LocalDate startDate,
            LocalDate endDate,
            int days,
            String reason,
            LeaveStatus status,
            Long decidedBy,
            Instant decidedAt,
            String decisionNote
    ) {}

    public record CreateLeaveRequest(
            @NotNull Long employeeId,
            @NotNull LeaveType leaveType,
            @NotNull LocalDate startDate,
            @NotNull LocalDate endDate,
            @Size(max = 500) String reason
    ) {}

    public record LeaveDecisionRequest(
            @Size(max = 500) String note
    ) {}

    public record HrSummaryDto(
            Long branchId,
            LocalDate date,
            long headcount,
            Map<String, Long> headcountByStatus,
            long presentToday,
            long pendingLeaves
    ) {}
}
