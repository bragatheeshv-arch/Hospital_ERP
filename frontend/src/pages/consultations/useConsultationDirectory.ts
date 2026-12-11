import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { listDoctorUsers, listDoctors, searchPatients } from './api';
import type { DoctorSummary, PatientSummary, UserSummary } from './types';

export interface ConsultationDirectory {
  patients: Map<number, PatientSummary>;
  doctors: Map<number, DoctorSummary>;
  users: Map<number, UserSummary>;
  patientName: (id: number) => string;
  doctorName: (id: number) => string;
}

/**
 * Directory maps back the patient/doctor labels the consultation records only
 * carry as ids. Queries are optional: a missing read permission leaves the
 * map empty and the caller renders the honest `Patient #id` fallback.
 */
export function useConsultationDirectory(branchId: number | null): ConsultationDirectory {
  const { user, hasPermission } = useAuth();
  const canReadUsers = hasPermission('USER_READ');

  const patientsQuery = useQuery({
    queryKey: ['directory', 'patients', branchId],
    queryFn: () => searchPatients('', branchId, 200),
    staleTime: 60_000,
    retry: false,
  });

  const doctorsQuery = useQuery({
    queryKey: ['directory', 'doctors', branchId],
    queryFn: () => listDoctors(branchId),
    staleTime: 60_000,
    retry: false,
  });

  const usersQuery = useQuery({
    queryKey: ['directory', 'doctor-users', branchId],
    queryFn: () => listDoctorUsers(branchId),
    staleTime: 60_000,
    retry: false,
    enabled: canReadUsers,
  });

  const patients = useMemo(() => {
    const map = new Map<number, PatientSummary>();
    (patientsQuery.data?.content ?? []).forEach((patient) => map.set(patient.id, patient));
    return map;
  }, [patientsQuery.data]);

  const doctors = useMemo(() => {
    const map = new Map<number, DoctorSummary>();
    (doctorsQuery.data?.content ?? []).forEach((doctor) => map.set(doctor.id, doctor));
    return map;
  }, [doctorsQuery.data]);

  const users = useMemo(() => {
    const map = new Map<number, UserSummary>();
    (usersQuery.data?.content ?? []).forEach((entry) => map.set(entry.id, entry));
    return map;
  }, [usersQuery.data]);

  const patientName = useMemo(
    () => (id: number) => {
      const patient = patients.get(id);
      if (patient) return patient.fullName;
      return `Patient #${id}`;
    },
    [patients],
  );

  const doctorName = useMemo(
    () => (id: number) => {
      const doctor = doctors.get(id);
      if (doctor) return doctor.fullName;
      const staff = users.get(id);
      if (staff) return staff.fullName;
      if (user && user.id === id) return user.fullName;
      return `Doctor #${id}`;
    },
    [doctors, users, user],
  );

  return { patients, doctors, users, patientName, doctorName };
}
