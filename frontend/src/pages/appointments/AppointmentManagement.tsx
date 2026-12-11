import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { addDays } from 'date-fns';
import {
  CalendarDays,
  CalendarPlus,
  Check,
  Clock,
  LayoutGrid,
  List,
  RotateCcw,
  UserX,
  XCircle,
} from 'lucide-react';
import { ApiClientError } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { usePagination } from '@/hooks/usePagination';
import { BranchSelector } from '@/components/BranchSelector';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { FilterPanel } from '@/components/FilterPanel';
import { FormInput } from '@/components/FormInput';
import { FormSelect } from '@/components/FormSelect';
import { FormTextarea } from '@/components/FormTextarea';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { Pagination } from '@/components/Pagination';
import { ProtectedAction } from '@/components/ProtectedAction';
import { SearchBar } from '@/components/SearchBar';
import { StatusBadge } from '@/components/StatusBadge';
import {
  createAppointment,
  listAppointments,
  updateAppointment,
  updateAppointmentStatus,
} from '@/services/appointments';
import { listDoctors } from '@/services/doctors';
import { getPatient, listPatients } from '@/services/patients';
import { extractErrorMessage, extractFieldErrors, getApiErrorCode } from '@/utils/errors';
import { formatClockTime, humanize, toDateInputValue } from '@/utils/format';
import type {
  AppointmentDto,
  AppointmentListParams,
  AppointmentRequest,
  DoctorListParams,
  PatientDto,
  PatientListParams,
} from '@/types/domain';

type LifecycleStatus =
  | 'SCHEDULED'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW';

/** Row shape of `GET /api/v1/doctors` — backend `DoctorSummaryDto`. */
interface DoctorOption {
  id: number;
  fullName: string;
  specialization?: string | null;
  departmentId?: number | null;
  available?: boolean;
}

interface SelectedPatient {
  id: number;
  name: string;
  patientNumber?: string | null;
}

const TERMINAL: LifecycleStatus[] = ['COMPLETED', 'CANCELLED', 'NO_SHOW'];

const TRANSITIONS: Record<LifecycleStatus, LifecycleStatus[]> = {
  SCHEDULED: ['CONFIRMED', 'CANCELLED', 'NO_SHOW'],
  CONFIRMED: ['CHECKED_IN', 'CANCELLED', 'NO_SHOW'],
  CHECKED_IN: ['IN_PROGRESS', 'CANCELLED', 'NO_SHOW'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED', 'NO_SHOW'],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

const FORWARD_ACTION: Partial<Record<LifecycleStatus, { status: LifecycleStatus; label: string }>> = {
  SCHEDULED: { status: 'CONFIRMED', label: 'Confirm' },
  CONFIRMED: { status: 'CHECKED_IN', label: 'Check in' },
  CHECKED_IN: { status: 'IN_PROGRESS', label: 'Start' },
  IN_PROGRESS: { status: 'COMPLETED', label: 'Complete' },
};

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'CHECKED_IN', label: 'Checked in' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'NO_SHOW', label: 'No show' },
];

const bookingSchema = z.object({
  patientId: z.string().min(1, 'Select a patient'),
  doctorId: z.string().min(1, 'Select a doctor'),
  appointmentDate: z.string().min(1, 'Choose an appointment date'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Choose a start time'),
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer'),
});

type BookingFormValues = z.infer<typeof bookingSchema>;

const rescheduleSchema = z.object({
  doctorId: z.string().min(1, 'Select a doctor'),
  appointmentDate: z.string().min(1, 'Choose an appointment date'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Choose a start time'),
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer'),
});

type RescheduleFormValues = z.infer<typeof rescheduleSchema>;

function lifecycle(status: string | null | undefined): LifecycleStatus | null {
  if (!status) return null;
  return status in TRANSITIONS ? (status as LifecycleStatus) : null;
}

function patientName(patient: Pick<PatientDto, 'fullName'>): string {
  return patient.fullName?.trim() || 'Patient';
}

function doctorSpecialty(doctor: DoctorOption): string {
  return doctor.specialization || 'General practice';
}

/**
 * The backend rejects a taken doctor slot with 409 `DOUBLE_BOOKING`
 * ("That doctor already has an appointment in this slot"). Surface that
 * message inline in the form as well as in the toast.
 */
function doubleBookingMessage(error: unknown): string | null {
  const status = error instanceof ApiClientError ? error.status : undefined;
  if (getApiErrorCode(error) === 'DOUBLE_BOOKING' || status === 409) {
    return extractErrorMessage(error, 'That doctor already has an appointment in this slot');
  }
  return null;
}

export default function AppointmentManagement() {
  const { currentBranchId, hasPermission } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const today = toDateInputValue(new Date());
  const tomorrow = toDateInputValue(addDays(new Date(), 1));

  const [date, setDate] = useState(() => searchParams.get('date') ?? today);
  const [doctorId, setDoctorId] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'table' | 'day'>('table');
  const [totalElements, setTotalElements] = useState(0);

  const [bookingOpen, setBookingOpen] = useState(false);
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<SelectedPatient | null>(null);
  const [pendingStatus, setPendingStatus] = useState<{
    appointment: AppointmentDto;
    status: LifecycleStatus;
  } | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<AppointmentDto | null>(null);
  const [bookingConflict, setBookingConflict] = useState<string | null>(null);
  const [rescheduleConflict, setRescheduleConflict] = useState<string | null>(null);

  const debouncedSearch = useDebounce(search, 350);
  const debouncedPatientSearch = useDebounce(patientSearch, 300);
  const canWrite = hasPermission('APPOINTMENT_WRITE');

  const bookingForm = useForm<BookingFormValues>({
    resolver: zodResolver(bookingSchema),
    defaultValues: {
      patientId: '',
      doctorId: '',
      appointmentDate: date || today,
      startTime: '',
      reason: '',
    },
  });

  const rescheduleForm = useForm<RescheduleFormValues>({
    resolver: zodResolver(rescheduleSchema),
    defaultValues: {
      doctorId: '',
      appointmentDate: today,
      startTime: '',
      reason: '',
    },
  });

  const pagination = usePagination({ initialSize: 20, totalElements });
  const { page, size, setPage, setSize, totalPages } = pagination;

  // The backend list endpoint has no free-text search parameter; the search
  // box filters the loaded page client-side (see `rows` below).
  const appointmentsQuery = useQuery({
    queryKey: ['appointments', currentBranchId, { date, doctorId, status, page, size }],
    queryFn: () => {
      const params: AppointmentListParams & { branchId?: number } = {
        branchId: currentBranchId ?? undefined,
        date: date || undefined,
        doctorId: doctorId ? Number(doctorId) : undefined,
        status: status || undefined,
        page,
        size,
      };
      return listAppointments(params);
    },
    enabled: currentBranchId !== null,
    placeholderData: (previous) => previous,
  });

  useEffect(() => {
    setTotalElements(appointmentsQuery.data?.totalElements ?? 0);
  }, [appointmentsQuery.data?.totalElements]);

  const doctorsQuery = useQuery({
    queryKey: ['doctors', currentBranchId, 'appointment-options'],
    queryFn: () => {
      const params: DoctorListParams & { branchId?: number } = {
        branchId: currentBranchId ?? undefined,
        page: 0,
        size: 200,
      };
      return listDoctors(params);
    },
    enabled: currentBranchId !== null,
  });

  const doctorRows = (doctorsQuery.data?.content ?? []) as unknown as DoctorOption[];

  const patientSearchQuery = useQuery({
    queryKey: ['patient-search', currentBranchId, debouncedPatientSearch],
    queryFn: () => {
      const params: PatientListParams & { branchId?: number } = {
        branchId: currentBranchId ?? undefined,
        search: debouncedPatientSearch,
        active: true,
        page: 0,
        size: 8,
      };
      return listPatients(params);
    },
    enabled: bookingOpen && currentBranchId !== null && debouncedPatientSearch.trim().length >= 2,
  });

  const prefillPatientId = Number(searchParams.get('patientId'));
  const hasPrefillPatient = Number.isInteger(prefillPatientId) && prefillPatientId > 0;
  const prefillOpened = useRef(false);

  const prefillPatientQuery = useQuery({
    queryKey: ['patient', prefillPatientId],
    queryFn: () => getPatient(prefillPatientId),
    enabled: hasPrefillPatient && bookingOpen,
  });

  useEffect(() => {
    if (!prefillOpened.current && searchParams.get('new') === '1' && hasPrefillPatient) {
      prefillOpened.current = true;
      setBookingOpen(true);
    }
  }, [hasPrefillPatient, searchParams]);

  useEffect(() => {
    if (prefillPatientQuery.data && !selectedPatient) {
      const patient = prefillPatientQuery.data;
      setSelectedPatient({
        id: patient.id,
        name: patientName(patient),
        patientNumber: patient.patientNumber,
      });
      bookingForm.setValue('patientId', String(patient.id), { shouldValidate: true });
    }
  }, [prefillPatientQuery.data, selectedPatient]);

  const rows = useMemo(() => {
    const content = appointmentsQuery.data?.content ?? [];
    const needle = debouncedSearch.trim().toLowerCase();
    if (!needle) return content;
    return content.filter((appointment) =>
      [appointment.patientName, appointment.patientNumber, appointment.doctorName, appointment.reason]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle)),
    );
  }, [appointmentsQuery.data?.content, debouncedSearch]);

  const groupedRows = useMemo(() => {
    const sorted = [...rows].sort((a, b) => a.startTime.localeCompare(b.startTime));
    const groups: Array<{ startTime: string; appointments: AppointmentDto[] }> = [];
    for (const appointment of sorted) {
      const last = groups[groups.length - 1];
      if (last && last.startTime === appointment.startTime) {
        last.appointments.push(appointment);
      } else {
        groups.push({ startTime: appointment.startTime, appointments: [appointment] });
      }
    }
    return groups;
  }, [rows]);

  const statusMutation = useMutation({
    mutationFn: ({ id, next }: { id: number; next: LifecycleStatus }) =>
      updateAppointmentStatus(id, { status: next }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
      void queryClient.invalidateQueries({ queryKey: ['appointments-today'] });
      void queryClient.invalidateQueries({ queryKey: ['patient-appointments'] });
      void queryClient.invalidateQueries({ queryKey: ['branch-dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['appointment-status'] });
      toastSuccess(`Appointment marked ${humanize(variables.next).toLowerCase()}.`);
      setPendingStatus(null);
    },
    onError: (error) => toastError(extractErrorMessage(error, 'Could not update the appointment status.')),
  });

  const bookingMutation = useMutation({
    mutationFn: (values: BookingFormValues) => {
      if (currentBranchId === null) throw new Error('Select a branch before booking.');
      return createAppointment({
        branchId: currentBranchId,
        patientId: Number(values.patientId),
        doctorId: Number(values.doctorId),
        appointmentDate: values.appointmentDate,
        startTime: values.startTime,
        reason: values.reason.trim() || undefined,
      } as unknown as AppointmentRequest);
    },
    onMutate: () => setBookingConflict(null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
      void queryClient.invalidateQueries({ queryKey: ['appointments-today'] });
      void queryClient.invalidateQueries({ queryKey: ['branch-dashboard'] });
      toastSuccess('Appointment booked.');
      closeBooking();
    },
    onError: (error) => {
      const conflict = doubleBookingMessage(error);
      if (conflict) {
        setBookingConflict(conflict);
        toastError(conflict);
        return;
      }
      const fieldErrors = extractFieldErrors(error);
      (Object.keys(bookingSchema.shape) as Array<keyof BookingFormValues>).forEach((field) => {
        const message = fieldErrors[field];
        if (message) bookingForm.setError(field, { type: 'server', message });
      });
      toastError(extractErrorMessage(error, 'Could not book the appointment.'));
    },
  });

  const rescheduleMutation = useMutation({
    mutationFn: (values: RescheduleFormValues) => {
      if (!rescheduleTarget) throw new Error('No appointment selected.');
      return updateAppointment(rescheduleTarget.id, {
        doctorId: values.doctorId ? Number(values.doctorId) : rescheduleTarget.doctorId,
        departmentId: rescheduleTarget.departmentId ?? undefined,
        appointmentDate: values.appointmentDate,
        startTime: values.startTime,
        reason: values.reason.trim() || undefined,
      });
    },
    onMutate: () => setRescheduleConflict(null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
      void queryClient.invalidateQueries({ queryKey: ['appointments-today'] });
      void queryClient.invalidateQueries({ queryKey: ['branch-dashboard'] });
      toastSuccess('Appointment rescheduled.');
      setRescheduleTarget(null);
    },
    onError: (error) => {
      const conflict = doubleBookingMessage(error);
      if (conflict) {
        setRescheduleConflict(conflict);
        toastError(conflict);
        return;
      }
      const fieldErrors = extractFieldErrors(error);
      (Object.keys(rescheduleSchema.shape) as Array<keyof RescheduleFormValues>).forEach((field) => {
        const message = fieldErrors[field];
        if (message) rescheduleForm.setError(field, { type: 'server', message });
      });
      toastError(extractErrorMessage(error, 'Could not reschedule the appointment.'));
    },
  });

  function resetFilters() {
    setDate(today);
    setDoctorId('');
    setStatus('');
    setSearch('');
    setPage(0);
    const next = new URLSearchParams(searchParams);
    next.delete('date');
    setSearchParams(next, { replace: true });
  }

  function openBooking() {
    setBookingConflict(null);
    bookingForm.reset({
      patientId: '',
      doctorId: '',
      appointmentDate: date || today,
      startTime: '',
      reason: '',
    });
    setSelectedPatient(null);
    setPatientSearch('');
    setBookingOpen(true);
  }

  function closeBooking() {
    if (bookingMutation.isPending) return;
    setBookingConflict(null);
    setBookingOpen(false);
    setSelectedPatient(null);
    setPatientSearch('');
    bookingForm.reset();
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    next.delete('patientId');
    setSearchParams(next, { replace: true });
  }

  function openReschedule(appointment: AppointmentDto) {
    setRescheduleConflict(null);
    rescheduleForm.reset({
      doctorId: String(appointment.doctorId),
      appointmentDate: appointment.appointmentDate,
      startTime: appointment.startTime.slice(0, 5),
      reason: appointment.reason ?? '',
    });
    setRescheduleTarget(appointment);
  }

  function runForward(appointment: AppointmentDto) {
    const current = lifecycle(appointment.status);
    if (!current) return;
    const action = FORWARD_ACTION[current];
    if (!action) return;
    statusMutation.mutate({ id: appointment.id, next: action.status });
  }

  function requestEscape(appointment: AppointmentDto, next: 'CANCELLED' | 'NO_SHOW') {
    setPendingStatus({ appointment, status: next });
  }

  function renderActions(appointment: AppointmentDto): ReactNode {
    const current = lifecycle(appointment.status);
    if (!current || TERMINAL.includes(current) || !canWrite) {
      return <span className="text-xs text-slate-400">—</span>;
    }

    const allowed = TRANSITIONS[current];
    const forward = FORWARD_ACTION[current];

    return (
      <div className="flex flex-wrap items-center justify-end gap-1">
        {forward && allowed.includes(forward.status) && (
          <button
            type="button"
            onClick={() => runForward(appointment)}
            disabled={statusMutation.isPending}
            className="inline-flex items-center gap-1 rounded-md bg-brand-600 px-2 py-1 text-xs font-medium text-white transition hover:bg-brand-700 disabled:opacity-60"
          >
            <Check className="h-3 w-3" /> {forward.label}
          </button>
        )}
        <button
          type="button"
          onClick={() => openReschedule(appointment)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
        >
          <RotateCcw className="h-3 w-3" /> Reschedule
        </button>
        {allowed.includes('CANCELLED') && (
          <button
            type="button"
            onClick={() => requestEscape(appointment, 'CANCELLED')}
            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-medium text-red-700 transition hover:bg-red-100"
          >
            <XCircle className="h-3 w-3" /> Cancel
          </button>
        )}
        {allowed.includes('NO_SHOW') && (
          <button
            type="button"
            onClick={() => requestEscape(appointment, 'NO_SHOW')}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
          >
            <UserX className="h-3 w-3" /> No show
          </button>
        )}
      </div>
    );
  }

  const columns = useMemo<DataTableColumn<AppointmentDto>[]>(
    () => [
      {
        key: 'time',
        header: 'Time',
        render: (appointment) => (
          <span className="inline-flex items-center gap-1 font-medium text-slate-900">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            {formatClockTime(appointment.startTime)}
          </span>
        ),
      },
      {
        key: 'patient',
        header: 'Patient',
        render: (appointment) => (
          <div>
            <p className="font-medium text-slate-900">{appointment.patientName}</p>
            <p className="text-xs text-slate-500">{appointment.patientNumber || '—'}</p>
          </div>
        ),
      },
      {
        key: 'doctor',
        header: 'Doctor',
        render: (appointment) => <span className="text-slate-700">{appointment.doctorName}</span>,
      },
      {
        key: 'department',
        header: 'Department',
        render: (appointment) => <span className="text-slate-700">{appointment.departmentName || '—'}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (appointment) => <StatusBadge status={appointment.status} />,
      },
      {
        key: 'reason',
        header: 'Reason',
        render: (appointment) => (
          <span className="line-clamp-2 max-w-xs text-slate-600">{appointment.reason || '—'}</span>
        ),
      },
    ],
    [],
  );

  if (currentBranchId === null) {
    return (
      <div className="space-y-6">
        <PageHeader title="Appointments" description="Booking and daily schedule for the selected branch." />
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-card">
          <BranchSelector />
        </div>
        <EmptyState title="No branch selected" description="Choose a branch to view its appointment book." />
      </div>
    );
  }

  const doctorOptions = doctorRows.map((doctor) => ({
    value: String(doctor.id),
    label: `${doctor.fullName} · ${doctorSpecialty(doctor)}`,
  }));
  // The backend rejects bookings against unavailable doctors, so the
  // booking/reschedule pickers only offer doctors accepting appointments.
  const bookingDoctorOptions = doctorRows
    .filter((doctor) => doctor.available !== false)
    .map((doctor) => ({
      value: String(doctor.id),
      label: `${doctor.fullName} · ${doctorSpecialty(doctor)}`,
    }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Appointments"
        description="Book, check in, and move patients through the consultation lifecycle."
        actions={
          <div className="flex items-center gap-3">
            <BranchSelector />
            {canWrite && (
              <ProtectedAction permission="APPOINTMENT_WRITE">
                <button
                  type="button"
                  onClick={openBooking}
                  className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-brand-700"
                >
                  <CalendarPlus className="h-4 w-4" /> Book appointment
                </button>
              </ProtectedAction>
            )}
          </div>
        }
      />

      <FilterPanel onReset={resetFilters}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="xl:col-span-2">
            <SearchBar
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(0);
              }}
              placeholder="Search patient, doctor or reason"
            />
          </div>
          <FormInput
            label="Date"
            type="date"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setPage(0);
            }}
          />
          <FormSelect
            label="Doctor"
            value={doctorId}
            onChange={(event) => {
              setDoctorId(event.target.value);
              setPage(0);
            }}
            options={[{ value: '', label: 'All doctors' }, ...doctorOptions]}
          />
          <FormSelect
            label="Status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(0);
            }}
            options={STATUS_OPTIONS}
          />
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDate(today);
                setPage(0);
              }}
              className={
                date === today
                  ? 'rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white'
                  : 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50'
              }
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => {
                setDate(tomorrow);
                setPage(0);
              }}
              className={
                date === tomorrow
                  ? 'rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white'
                  : 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50'
              }
            >
              Tomorrow
            </button>
            <button
              type="button"
              onClick={() => {
                setDate('');
                setPage(0);
              }}
              className={
                date === ''
                  ? 'rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white'
                  : 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50'
              }
            >
              All dates
            </button>
          </div>
        </div>
      </FilterPanel>

      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-600">
          {appointmentsQuery.data?.totalElements ?? 0} appointment
          {(appointmentsQuery.data?.totalElements ?? 0) === 1 ? '' : 's'}
          {debouncedSearch ? ' (filtered on this page)' : ''}
        </p>
        <div className="inline-flex overflow-hidden rounded-lg border border-slate-300">
          <button
            type="button"
            onClick={() => setView('table')}
            aria-pressed={view === 'table'}
            className={
              view === 'table'
                ? 'inline-flex items-center gap-1 bg-brand-600 px-3 py-1.5 text-xs font-medium text-white'
                : 'inline-flex items-center gap-1 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50'
            }
          >
            <List className="h-3.5 w-3.5" /> Table
          </button>
          <button
            type="button"
            onClick={() => setView('day')}
            aria-pressed={view === 'day'}
            className={
              view === 'day'
                ? 'inline-flex items-center gap-1 bg-brand-600 px-3 py-1.5 text-xs font-medium text-white'
                : 'inline-flex items-center gap-1 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50'
            }
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Day view
          </button>
        </div>
      </div>

      {view === 'table' ? (
        <>
          <DataTable<AppointmentDto>
            columns={columns}
            data={rows}
            rowKey={(appointment) => appointment.id}
            loading={appointmentsQuery.isLoading || appointmentsQuery.isFetching}
            error={appointmentsQuery.isError ? extractErrorMessage(appointmentsQuery.error) : null}
            onRetry={() => appointmentsQuery.refetch()}
            emptyMessage="No appointments match these filters."
            actions={(appointment) => renderActions(appointment)}
          />
          <Pagination
            page={page}
            size={size}
            totalPages={totalPages}
            totalElements={appointmentsQuery.data?.totalElements ?? 0}
            onPageChange={setPage}
            onSizeChange={setSize}
          />
        </>
      ) : appointmentsQuery.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-20 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : appointmentsQuery.isError ? (
        <ErrorState error={appointmentsQuery.error} onRetry={() => appointmentsQuery.refetch()} />
      ) : groupedRows.length === 0 ? (
        <EmptyState title="Nothing scheduled" description="No appointments match these filters." />
      ) : (
        <div className="space-y-5">
          {groupedRows.map((group) => (
            <section key={group.startTime} className="rounded-xl border border-slate-200 bg-white shadow-card">
              <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3">
                <CalendarDays className="h-4 w-4 text-brand-600" />
                <h2 className="text-sm font-semibold text-slate-900">{formatClockTime(group.startTime)}</h2>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                  {group.appointments.length}
                </span>
              </div>
              <ul className="divide-y divide-slate-100">
                {group.appointments.map((appointment) => (
                  <li key={appointment.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">
                        {appointment.patientName}
                        {appointment.patientNumber ? (
                          <span className="ml-2 font-mono text-xs font-normal text-slate-500">
                            {appointment.patientNumber}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-slate-500">
                        {appointment.doctorName}
                        {appointment.departmentName ? ` · ${appointment.departmentName}` : ''}
                        {appointment.reason ? ` · ${appointment.reason}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={appointment.status} />
                      {renderActions(appointment)}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Modal open={bookingOpen} onClose={closeBooking} title="Book appointment">
        <form onSubmit={bookingForm.handleSubmit((values) => bookingMutation.mutate(values))} className="space-y-4">
          {bookingConflict && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
              {bookingConflict} Choose another doctor or time.
            </div>
          )}
          <div>
            <label htmlFor="patient-lookup" className="mb-1 block text-sm font-medium text-slate-700">
              Patient
            </label>
            {selectedPatient ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2">
                <div>
                  <p className="text-sm font-medium text-brand-900">{selectedPatient.name}</p>
                  <p className="text-xs text-brand-700">{selectedPatient.patientNumber || `Patient #${selectedPatient.id}`}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPatient(null);
                    bookingForm.setValue('patientId', '', { shouldValidate: false });
                  }}
                  className="text-xs font-medium text-brand-700 hover:underline"
                >
                  Change
                </button>
              </div>
            ) : (
              <>
                <input
                  id="patient-lookup"
                  type="text"
                  value={patientSearch}
                  onChange={(event) => setPatientSearch(event.target.value)}
                  placeholder="Search patient by name, phone or number"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
                  autoComplete="off"
                />
                {patientSearchQuery.isFetching && (
                  <p className="mt-1 text-xs text-slate-500">Searching…</p>
                )}
                {patientSearchQuery.isError && (
                  <p className="mt-1 text-xs text-red-600">{extractErrorMessage(patientSearchQuery.error)}</p>
                )}
                {debouncedPatientSearch.trim().length >= 2 &&
                  !patientSearchQuery.isFetching &&
                  (patientSearchQuery.data?.content.length ?? 0) === 0 && (
                    <p className="mt-1 text-xs text-slate-500">No active patient matches that search.</p>
                  )}
                {(patientSearchQuery.data?.content.length ?? 0) > 0 && (
                  <ul className="mt-1 max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                    {patientSearchQuery.data?.content.map((patient) => (
                      <li key={patient.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPatient({
                              id: patient.id,
                              name: patientName(patient),
                              patientNumber: patient.patientNumber,
                            });
                            bookingForm.setValue('patientId', String(patient.id), { shouldValidate: true });
                            setPatientSearch('');
                          }}
                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50"
                        >
                          <span>
                            <span className="font-medium text-slate-900">{patientName(patient)}</span>
                            <span className="ml-2 text-xs text-slate-500">{patient.patientNumber}</span>
                          </span>
                          <span className="text-xs text-slate-500">{patient.phone || ''}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            <input type="hidden" {...bookingForm.register('patientId')} />
            {bookingForm.formState.errors.patientId && (
              <p className="mt-1 text-xs text-red-600">{bookingForm.formState.errors.patientId.message}</p>
            )}
          </div>

          <FormSelect
            label="Doctor"
            options={[{ value: '', label: doctorsQuery.isLoading ? 'Loading doctors…' : 'Select doctor' }, ...bookingDoctorOptions]}
            error={bookingForm.formState.errors.doctorId?.message}
            {...bookingForm.register('doctorId')}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormInput
              label="Date"
              type="date"
              min={today}
              error={bookingForm.formState.errors.appointmentDate?.message}
              {...bookingForm.register('appointmentDate')}
            />
            <FormInput
              label="Start time"
              type="time"
              error={bookingForm.formState.errors.startTime?.message}
              {...bookingForm.register('startTime')}
            />
          </div>

          <FormTextarea
            label="Reason"
            rows={2}
            placeholder="Presenting complaint or visit reason"
            error={bookingForm.formState.errors.reason?.message}
            {...bookingForm.register('reason')}
          />

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={closeBooking}
              disabled={bookingMutation.isPending}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={bookingMutation.isPending || !selectedPatient}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {bookingMutation.isPending ? 'Booking…' : 'Book appointment'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={rescheduleTarget !== null} onClose={() => setRescheduleTarget(null)} title="Reschedule appointment">
        <form onSubmit={rescheduleForm.handleSubmit((values) => rescheduleMutation.mutate(values))} className="space-y-4">
          {rescheduleConflict && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
              {rescheduleConflict} Choose another doctor or time.
            </div>
          )}
          {rescheduleTarget && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
              <span className="font-medium text-slate-900">{rescheduleTarget.patientName}</span> with{' '}
              {rescheduleTarget.doctorName} on {rescheduleTarget.appointmentDate} at{' '}
              {formatClockTime(rescheduleTarget.startTime)}
            </div>
          )}
          <FormSelect
            label="Doctor"
            options={[{ value: '', label: 'Select doctor' }, ...bookingDoctorOptions]}
            error={rescheduleForm.formState.errors.doctorId?.message}
            {...rescheduleForm.register('doctorId')}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormInput
              label="New date"
              type="date"
              min={today}
              error={rescheduleForm.formState.errors.appointmentDate?.message}
              {...rescheduleForm.register('appointmentDate')}
            />
            <FormInput
              label="New start time"
              type="time"
              error={rescheduleForm.formState.errors.startTime?.message}
              {...rescheduleForm.register('startTime')}
            />
          </div>
          <FormTextarea
            label="Reason"
            rows={2}
            error={rescheduleForm.formState.errors.reason?.message}
            {...rescheduleForm.register('reason')}
          />
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setRescheduleTarget(null)}
              disabled={rescheduleMutation.isPending}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={rescheduleMutation.isPending}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {rescheduleMutation.isPending ? 'Saving…' : 'Reschedule'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmationDialog
        open={pendingStatus !== null}
        title={pendingStatus?.status === 'CANCELLED' ? 'Cancel appointment' : 'Mark as no-show'}
        message={
          pendingStatus
            ? `${pendingStatus.status === 'CANCELLED' ? 'Cancel' : 'Mark as no-show'} the appointment for ${
                pendingStatus.appointment.patientName
              } at ${formatClockTime(pendingStatus.appointment.startTime)}?`
            : ''
        }
        confirmLabel={pendingStatus?.status === 'CANCELLED' ? 'Cancel appointment' : 'Mark no-show'}
        destructive={pendingStatus?.status === 'CANCELLED'}
        onConfirm={() => {
          if (pendingStatus) {
            statusMutation.mutate({ id: pendingStatus.appointment.id, next: pendingStatus.status });
          }
        }}
        onClose={() => setPendingStatus(null)}
        loading={statusMutation.isPending}
      />
    </div>
  );
}
