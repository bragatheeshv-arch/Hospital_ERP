import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, type Control, type FieldErrors, type UseFormRegister } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import {
  ArrowLeft,
  CalendarPlus,
  Clock,
  Droplets,
  FlaskConical,
  IdCard,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldAlert,
  Stethoscope,
  UserRound,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { FormInput } from '@/components/FormInput';
import { FormSelect } from '@/components/FormSelect';
import { FormTextarea } from '@/components/FormTextarea';
import { LoadingState } from '@/components/LoadingState';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { ProtectedAction } from '@/components/ProtectedAction';
import { StatusBadge } from '@/components/StatusBadge';
import { listAppointments } from '@/services/appointments';
import { listConsultations } from '@/services/consultations';
import { patientLabHistory } from '@/services/laboratory';
import { getPatient, getPatientTimeline, updatePatient } from '@/services/patients';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';
import { formatClockTime, formatDate, formatDateTime, humanize } from '@/utils/format';
import type {
  AppointmentDto,
  AppointmentListParams,
  ConsultationListParams,
  PatientDto,
  PatientUpdateRequest,
} from '@/types/domain';
import {
  BLOOD_GROUP_OPTIONS,
  EMPTY_PATIENT_FORM,
  GENDER_OPTIONS,
  patientAge,
  patientDisplayName,
  patientSchema,
  patientToForm,
  toPatientPayload,
  type PatientFormValues,
} from './patientForm';
import IdentifierRows from './IdentifierRows';

interface PatientIdentifier {
  id?: number;
  branchId?: number;
  identifierType: string;
  identifierValue: string;
}

interface PatientDetail extends Omit<PatientDto, 'identifiers'> {
  identifiers?: PatientIdentifier[];
}

/** Backend `PatientTimelineDto`: the patient plus their appointment history. */
interface PatientTimelineResponse {
  patient: PatientDetail;
  appointments: AppointmentDto[];
}

interface ConsultationRecord {
  id: number;
  status?: string | null;
  symptoms?: string | null;
  clinicalNotes?: string | null;
  diagnosisSummary?: string | null;
  followUpDate?: string | null;
  createdAt?: string;
}

/** Backend `LabRequestSummaryDto` returned by `/lab/patients/{id}/history`. */
interface LabRequestSummary {
  id: number;
  requestNumber: string;
  status: string;
  requestedAt?: string;
  completedAt?: string | null;
  releasedAt?: string | null;
  notes?: string | null;
}

type TimelineKind = 'registration' | 'appointment' | 'consultation' | 'lab';

interface TimelineEvent {
  key: string;
  at: string | null;
  kind: TimelineKind;
  title: string;
  detail?: string | null;
  status?: string | null;
}

const TIMELINE_ICONS: Record<TimelineKind, LucideIcon> = {
  registration: UserPlus,
  appointment: CalendarPlus,
  consultation: Stethoscope,
  lab: FlaskConical,
};

const editSchema = patientSchema.extend({
  active: z.enum(['true', 'false']),
});

type EditFormValues = z.infer<typeof editSchema>;

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'appointments', label: 'Appointments' },
  { id: 'consultations', label: 'Consultations' },
  { id: 'laboratory', label: 'Laboratory' },
] as const;

type TabId = (typeof TABS)[number]['id'];

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm text-slate-900">{value === null || value === undefined || value === '' ? '—' : value}</dd>
    </div>
  );
}

export default function PatientDetails() {
  const { id } = useParams<{ id: string }>();
  const patientId = Number(id);
  const hasValidId = Number.isInteger(patientId) && patientId > 0;

  const { currentBranchId, hasPermission } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [tab, setTab] = useState<TabId>('overview');
  const [editOpen, setEditOpen] = useState(false);

  const patientQuery = useQuery({
    queryKey: ['patient', patientId],
    queryFn: () => getPatient(patientId) as unknown as Promise<PatientDetail>,
    enabled: hasValidId,
  });

  const timelineQuery = useQuery({
    queryKey: ['patient-timeline', patientId],
    queryFn: () => getPatientTimeline(patientId) as unknown as Promise<PatientTimelineResponse>,
    enabled: hasValidId && tab === 'timeline',
  });

  const appointmentsQuery = useQuery({
    queryKey: ['patient-appointments', patientId, currentBranchId],
    queryFn: () => {
      const params: AppointmentListParams & { branchId?: number } = {
        branchId: currentBranchId ?? undefined,
        patientId,
        page: 0,
        size: 20,
      };
      return listAppointments(params);
    },
    enabled: hasValidId && currentBranchId !== null && tab === 'appointments',
  });

  const consultationsQuery = useQuery({
    queryKey: ['patient-consultations', patientId, currentBranchId],
    queryFn: () => {
      const params: ConsultationListParams & { branchId?: number } = {
        branchId: currentBranchId ?? undefined,
        patientId,
        page: 0,
        size: 20,
      };
      return listConsultations(params);
    },
    enabled: hasValidId && currentBranchId !== null && (tab === 'consultations' || tab === 'timeline'),
  });

  // Backend history endpoint returns a bare list, not a PageResponse.
  const labQuery = useQuery({
    queryKey: ['patient-lab', patientId],
    queryFn: () => patientLabHistory(patientId) as unknown as Promise<LabRequestSummary[]>,
    enabled: hasValidId && (tab === 'laboratory' || tab === 'timeline'),
  });

  const patient = patientQuery.data;

  const consultationRows = (consultationsQuery.data?.content ?? []) as unknown as ConsultationRecord[];

  const timelineEvents = useMemo<TimelineEvent[]>(() => {
    const events: TimelineEvent[] = [];

    if (patient?.createdAt) {
      events.push({
        key: 'registered',
        at: patient.createdAt,
        kind: 'registration',
        title: 'Patient registered',
        detail: patient.patientNumber,
      });
    }

    for (const appointment of timelineQuery.data?.appointments ?? []) {
      const startTime = appointment.startTime.length === 5 ? `${appointment.startTime}:00` : appointment.startTime;
      events.push({
        key: `appointment-${appointment.id}`,
        at: `${appointment.appointmentDate}T${startTime}`,
        kind: 'appointment',
        title: `Appointment with ${appointment.doctorName}`,
        detail:
          [appointment.departmentName, appointment.reason].filter(Boolean).join(' · ') || null,
        status: appointment.status,
      });
    }

    for (const consultation of consultationRows) {
      events.push({
        key: `consultation-${consultation.id}`,
        at: consultation.createdAt ?? null,
        kind: 'consultation',
        title: `Consultation #${consultation.id}`,
        detail: consultation.diagnosisSummary || consultation.symptoms || consultation.clinicalNotes,
        status: consultation.status ?? null,
      });
    }

    for (const request of labQuery.data ?? []) {
      events.push({
        key: `lab-${request.id}`,
        at: request.requestedAt ?? null,
        kind: 'lab',
        title: `Lab request ${request.requestNumber}`,
        detail: request.notes ?? null,
        status: request.status,
      });
    }

    return events.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
  }, [patient?.createdAt, patient?.patientNumber, timelineQuery.data, consultationRows, labQuery.data]);

  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EditFormValues>({
    resolver: zodResolver(editSchema),
    defaultValues: { ...EMPTY_PATIENT_FORM, active: 'true' },
  });

  const updateMutation = useMutation({
    mutationFn: (values: EditFormValues) => {
      if (!patient) throw new Error('Patient is not loaded.');
      const branchId = patient.branchId ?? currentBranchId;
      if (branchId === null) throw new Error('Select a branch before editing a patient.');

      // `branchId`/`fullName` are required on `PatientUpdateRequest`; the
      // branch falls back to the loaded patient's branch above.
      const payload = toPatientPayload(
        values,
        branchId,
        values.active === 'true',
      ) as unknown as PatientUpdateRequest;
      if (!payload.branchId || !payload.fullName) {
        throw new Error('Patient branch and full name are required to update.');
      }
      return updatePatient(patientId, payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['patient', patientId] });
      void queryClient.invalidateQueries({ queryKey: ['patients'] });
      toastSuccess('Patient updated.');
      setEditOpen(false);
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      (Object.keys(editSchema.shape) as Array<keyof EditFormValues>).forEach((field) => {
        const message = fieldErrors[field];
        if (message) setError(field, { type: 'server', message });
      });
      toastError(extractErrorMessage(error, 'Could not update the patient.'));
    },
  });

  function openEdit() {
    if (!patient) return;
    reset({ ...patientToForm(patient), active: patient.active ? 'true' : 'false' });
    setEditOpen(true);
  }

  function closeEdit() {
    if (isSubmitting) return;
    setEditOpen(false);
  }

  if (!hasValidId) {
    return (
      <div className="space-y-6">
        <PageHeader title="Patient" />
        <ErrorState error={new Error('The patient id in the address is not valid.')} />
      </div>
    );
  }

  if (patientQuery.isLoading) {
    return <LoadingState label="Loading patient record…" />;
  }

  if (patientQuery.isError || !patient) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => navigate('/branch/patients')}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" /> Back to patients
        </button>
        <ErrorState
          error={patientQuery.error ?? new Error('Patient not found.')}
          onRetry={() => patientQuery.refetch()}
        />
      </div>
    );
  }

  const name = patientDisplayName(patient);
  const allergies = patient.allergies?.trim();
  const canEdit = hasPermission('PATIENT_WRITE');
  const canBook = hasPermission('APPOINTMENT_WRITE');
  const canConsult = hasPermission('CONSULTATION_WRITE');

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => navigate('/branch/patients')}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 transition hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" /> Back to patients
      </button>

      <PageHeader
        title={name}
        description={`${patient.patientNumber} · ${patientAge(patient.dateOfBirth)} · ${humanize(patient.gender)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <ProtectedAction permission="PATIENT_WRITE">
                <button
                  type="button"
                  onClick={openEdit}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  <Pencil className="h-4 w-4" /> Edit
                </button>
              </ProtectedAction>
            )}
            {canBook && (
              <Link
                to={`/branch/appointments?patientId=${patient.id}&new=1`}
                className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-brand-700"
              >
                <CalendarPlus className="h-4 w-4" /> Book appointment
              </Link>
            )}
            {canConsult && (
              <Link
                to={`/branch/consultations/new?patientId=${patient.id}`}
                className="inline-flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm font-medium text-brand-700 transition hover:bg-brand-100"
              >
                <Stethoscope className="h-4 w-4" /> Start consultation
              </Link>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={patient.active ? 'ACTIVE' : 'INACTIVE'} />
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
          <IdCard className="h-3.5 w-3.5" /> {patient.patientNumber || 'No patient number'}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
          <Droplets className="h-3.5 w-3.5" /> {patient.bloodGroup || 'Blood group not recorded'}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
          <UserRound className="h-3.5 w-3.5" /> {humanize(patient.gender)}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
          <Clock className="h-3.5 w-3.5" /> {patientAge(patient.dateOfBirth)}
        </span>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
          {patient.branchName || `Branch ${patient.branchId}`}
        </span>
      </div>

      {allergies ? (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <p className="text-sm font-semibold text-red-800">Allergy alert</p>
            <p className="mt-0.5 text-sm text-red-700">{allergies}</p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          No known allergies recorded.
        </div>
      )}

      <div className="border-b border-slate-200">
        <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Patient record tabs">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={
                tab === item.id
                  ? 'whitespace-nowrap border-b-2 border-brand-600 px-4 py-2.5 text-sm font-semibold text-brand-700'
                  : 'whitespace-nowrap border-b-2 border-transparent px-4 py-2.5 text-sm font-medium text-slate-500 hover:text-slate-800'
              }
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-card">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Phone className="h-4 w-4 text-brand-600" /> Contact
            </h2>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Detail label="Phone" value={patient.phone} />
              <Detail
                label="Email"
                value={
                  patient.email ? (
                    <a href={`mailto:${patient.email}`} className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                      <Mail className="h-3.5 w-3.5" /> {patient.email}
                    </a>
                  ) : (
                    '—'
                  )
                }
              />
              <Detail label="Date of birth" value={formatDate(patient.dateOfBirth)} />
              <Detail label="Age" value={patientAge(patient.dateOfBirth)} />
              <Detail label="Gender" value={humanize(patient.gender)} />
              <Detail label="Blood group" value={patient.bloodGroup} />
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-card">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <MapPin className="h-4 w-4 text-brand-600" /> Address & registration
            </h2>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Detail label="Address" value={patient.address} />
              </div>
              <Detail label="Branch" value={patient.branchName || `Branch ${patient.branchId}`} />
              <Detail label="Registered" value={formatDate(patient.createdAt)} />
              <Detail label="Last updated" value={formatDate(patient.updatedAt)} />
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-card lg:col-span-2">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ShieldAlert className="h-4 w-4 text-brand-600" /> Emergency contact
            </h2>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Detail label="Name" value={patient.emergencyContactName} />
              <Detail label="Phone" value={patient.emergencyContactPhone} />
              <Detail label="Allergies" value={patient.allergies} />
            </dl>
            {(patient.identifiers?.length ?? 0) > 0 && (
              <div className="mt-5 border-t border-slate-100 pt-4">
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Identifiers</p>
                <ul className="flex flex-wrap gap-2">
                  {patient.identifiers?.map((identifier) => (
                    <li
                      key={`${identifier.identifierType}-${identifier.identifierValue}`}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
                    >
                      <span className="font-medium">{humanize(identifier.identifierType)}:</span>{' '}
                      {identifier.identifierValue}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'timeline' && (
        <section className="rounded-xl border border-slate-200 bg-white shadow-card">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Clock className="h-4 w-4 text-brand-600" /> Patient timeline
            </h2>
            <span className="text-xs text-slate-500">{timelineEvents.length} events</span>
          </div>
          {timelineQuery.isLoading ? (
            <div className="p-5">
              <LoadingState label="Loading timeline…" />
            </div>
          ) : timelineQuery.isError ? (
            <div className="p-5">
              <ErrorState error={timelineQuery.error} onRetry={() => timelineQuery.refetch()} />
            </div>
          ) : timelineEvents.length === 0 ? (
            <div className="p-5">
              <EmptyState title="No timeline events" description="Registration, appointments, consultations and lab requests will appear here." />
            </div>
          ) : (
            <ol className="relative ml-8 space-y-5 border-l border-slate-200 py-5 pl-6 pr-5">
              {timelineEvents.map((event) => {
                const Icon = TIMELINE_ICONS[event.kind];
                return (
                  <li key={event.key} className="relative">
                    <span className="absolute -left-[43px] top-0 flex h-6 w-6 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-900">{event.title}</p>
                      {event.status && <StatusBadge status={event.status} />}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{formatDateTime(event.at)}</p>
                    {event.detail && <p className="mt-1 text-sm text-slate-600">{event.detail}</p>}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}

      {tab === 'appointments' && (
        <section className="rounded-xl border border-slate-200 bg-white shadow-card">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CalendarPlus className="h-4 w-4 text-brand-600" /> Appointment history
            </h2>
            <span className="text-xs text-slate-500">{appointmentsQuery.data?.totalElements ?? 0} total</span>
          </div>
          {appointmentsQuery.isLoading ? (
            <div className="p-5">
              <LoadingState label="Loading appointments…" />
            </div>
          ) : appointmentsQuery.isError ? (
            <div className="p-5">
              <ErrorState error={appointmentsQuery.error} onRetry={() => appointmentsQuery.refetch()} />
            </div>
          ) : (appointmentsQuery.data?.content.length ?? 0) === 0 ? (
            <div className="p-5">
              <EmptyState title="No appointments" description="This patient has no appointments recorded yet." />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {appointmentsQuery.data?.content.map((appointment) => (
                <li key={appointment.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {formatDate(appointment.appointmentDate)} · {formatClockTime(appointment.startTime)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {appointment.doctorName}
                      {appointment.departmentName ? ` · ${appointment.departmentName}` : ''}
                      {appointment.reason ? ` · ${appointment.reason}` : ''}
                    </p>
                  </div>
                  <StatusBadge status={appointment.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'consultations' && (
        <section className="rounded-xl border border-slate-200 bg-white shadow-card">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Stethoscope className="h-4 w-4 text-brand-600" /> Consultation history
            </h2>
            <span className="text-xs text-slate-500">{consultationsQuery.data?.totalElements ?? 0} total</span>
          </div>
          {consultationsQuery.isLoading ? (
            <div className="p-5">
              <LoadingState label="Loading consultations…" />
            </div>
          ) : consultationsQuery.isError ? (
            <div className="p-5">
              <ErrorState error={consultationsQuery.error} onRetry={() => consultationsQuery.refetch()} />
            </div>
          ) : (consultationsQuery.data?.content.length ?? 0) === 0 ? (
            <div className="p-5">
              <EmptyState title="No consultations" description="Consultation notes will appear here once recorded." />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {consultationRows.map((consultation) => (
                <li key={consultation.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">
                      Consultation #{consultation.id} · {formatDate(consultation.createdAt)}
                    </p>
                    {consultation.status && <StatusBadge status={consultation.status} />}
                  </div>
                  <p className="mt-1 text-sm text-slate-700">
                    {consultation.diagnosisSummary || consultation.symptoms || consultation.clinicalNotes || 'No summary recorded.'}
                  </p>
                  {consultation.followUpDate && (
                    <p className="mt-1 text-xs text-slate-500">Follow-up: {formatDate(consultation.followUpDate)}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'laboratory' && (
        <section className="rounded-xl border border-slate-200 bg-white shadow-card">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FlaskConical className="h-4 w-4 text-brand-600" /> Laboratory history
            </h2>
          </div>
          {labQuery.isLoading ? (
            <div className="p-5">
              <LoadingState label="Loading laboratory requests…" />
            </div>
          ) : labQuery.isError ? (
            <div className="p-5">
              <ErrorState error={labQuery.error} onRetry={() => labQuery.refetch()} />
            </div>
          ) : (labQuery.data?.length ?? 0) === 0 ? (
            <div className="p-5">
              <EmptyState title="No laboratory requests" description="Lab orders raised for this patient will appear here." />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {labQuery.data?.map((request) => (
                <li key={request.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{request.requestNumber}</p>
                    <p className="text-xs text-slate-500">
                      Requested {formatDate(request.requestedAt)}
                      {request.notes ? ` · ${request.notes}` : ''}
                    </p>
                  </div>
                  <StatusBadge status={request.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <Modal open={editOpen} onClose={closeEdit} title="Edit patient">
        <form onSubmit={handleSubmit((values) => updateMutation.mutate(values))} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormInput label="Full name" error={errors.fullName?.message} {...register('fullName')} />
            <FormInput
              label="Date of birth"
              type="date"
              max={new Date().toISOString().slice(0, 10)}
              error={errors.dateOfBirth?.message}
              {...register('dateOfBirth')}
            />
            <FormSelect label="Gender" options={GENDER_OPTIONS} error={errors.gender?.message} {...register('gender')} />
            <FormInput label="Phone" type="tel" error={errors.phone?.message} {...register('phone')} />
            <FormInput label="Email" type="email" error={errors.email?.message} {...register('email')} />
            <FormSelect
              label="Blood group"
              options={BLOOD_GROUP_OPTIONS}
              error={errors.bloodGroup?.message}
              {...register('bloodGroup')}
            />
            <FormSelect
              label="Status"
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ]}
              error={errors.active?.message}
              {...register('active')}
            />
          </div>

          <FormTextarea label="Address" rows={2} error={errors.address?.message} {...register('address')} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormInput
              label="Emergency contact name"
              error={errors.emergencyContactName?.message}
              {...register('emergencyContactName')}
            />
            <FormInput
              label="Emergency contact phone"
              type="tel"
              error={errors.emergencyContactPhone?.message}
              {...register('emergencyContactPhone')}
            />
          </div>

          <FormTextarea label="Allergies" rows={2} error={errors.allergies?.message} {...register('allergies')} />

          {/* `active` lives outside patientSchema; the identifiers field shape is shared. */}
          <IdentifierRows
            control={control as unknown as Control<PatientFormValues>}
            register={register as unknown as UseFormRegister<PatientFormValues>}
            errors={errors as unknown as FieldErrors<PatientFormValues>}
          />

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={closeEdit}
              disabled={isSubmitting}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
