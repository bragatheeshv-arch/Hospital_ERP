package com.medicalerp.appointment.repository;

import com.medicalerp.appointment.entity.Appointment;
import com.medicalerp.appointment.entity.AppointmentStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Collection;
import java.util.List;

public interface AppointmentRepository extends JpaRepository<Appointment, Long>, JpaSpecificationExecutor<Appointment> {

    boolean existsByDoctorIdAndAppointmentDateAndStartTimeAndStatusIn(
            Long doctorId, LocalDate appointmentDate, LocalTime startTime, Collection<AppointmentStatus> statuses);

    boolean existsByDoctorIdAndAppointmentDateAndStartTimeAndStatusInAndIdNot(
            Long doctorId, LocalDate appointmentDate, LocalTime startTime,
            Collection<AppointmentStatus> statuses, Long id);

    List<Appointment> findByDoctorIdAndAppointmentDateAndStatusIn(
            Long doctorId, LocalDate appointmentDate, Collection<AppointmentStatus> statuses);

    List<Appointment> findByPatientIdOrderByAppointmentDateDescStartTimeDesc(Long patientId);

    List<Appointment> findByBranchIdAndAppointmentDateOrderByStartTimeAsc(
            Long branchId, LocalDate appointmentDate);

    List<Appointment> findByBranchIdInAndAppointmentDateOrderByStartTimeAsc(
            Collection<Long> branchIds, LocalDate appointmentDate);

    List<Appointment> findByOrganizationIdAndAppointmentDateOrderByStartTimeAsc(
            Long organizationId, LocalDate appointmentDate);
}
