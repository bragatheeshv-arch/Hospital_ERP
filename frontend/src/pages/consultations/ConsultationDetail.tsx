import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertCircle,
  CheckCircle2,
  FilePenLine,
  Loader2,
  Lock,
  Pencil,
  Pill,
  Plus,
  Printer,
  Save,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { StatusBadge } from '../../components/StatusBadge';
import { LoadingState } from '../../components/LoadingState';
import { ErrorState } from '../../components/ErrorState';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';
import { ConfirmationDialog } from '../../components/ConfirmationDialog';
import { FormTextarea } from '../../components/FormTextarea';
import { DatePicker } from '../../components/DatePicker';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { extractErrorMessage } from '../../utils/errors';
import { formatDate, formatDateTime } from '../../utils/format';
import {
  amendConsultation,
  finalizeConsultation,
  getConsultation,
  getDoctor,
  getPatient,
  getUser,
  issuePrescription,
  listPatientPrescriptions,
  updateConsultation,
} from './api';
import { PrescriptionModal } from './PrescriptionModal';
import type {
  ConsultationDto,
  ConsultationEditValues,
  PrescriptionDto,
} from './types';

const editSchema = z.object({
  symptoms: z.string().max(2000, 'Symptoms are limited to 2000 characters'),
  clinicalNotes: z.string().max(4000, 'Notes are limited to 4000 characters'),
  diagnosisSummary: z.string().max(2000, 'Summary is limited to 2000 characters'),
  followUpDate: z.string(),
});

const amendSchema = z.object({
  amendmentReason: z
    .string()
    .trim()
    .min(10, 'Give a reason of at least 10 characters')
    .max(1000, 'Reason is limited to 1000 characters'),
});

type AmendFormValues = z.infer<typeof amendSchema>;

type Section = 'record' | 'prescriptions';

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-800">{value}</dd>
    </div>
  );
}

function ImmutabilityBanner({ consultation }: { consultation: ConsultationDto }) {
  if (consultation.status === 'FINALIZED') {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-amber-900">Finalized clinical record — immutable</p>
          <p className="mt-0.5 text-sm text-amber-800">
            The encounter was signed on {formatDateTime(consultation.finalizedAt)}. Use Amend to
            create a corrected copy; this record will never change.
          </p>
        </div>
      </div>
    );
  }

  if (consultation.status === 'AMENDED') {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
        <FilePenLine className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-amber-900">Amended record — immutable</p>
          <p className="mt-0.5 text-sm text-amber-800">
            Reason: {consultation.amendmentReason?.trim() || 'Not recorded.'}
            {consultation.amendedFromId ? (
              <>
                {' '}
                <Link
                  to={`/branch/consultations/${consultation.amendedFromId}`}
                  className="font-medium underline decoration-amber-400 underline-offset-2 hover:text-amber-900"
                >
                  View original #{consultation.amendedFromId}
                </Link>
              </>
            ) : null}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
      <Pencil className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold text-blue-900">Draft encounter</p>
        <p className="mt-0.5 text-sm text-blue-800">
          This record is editable until it is finalized. Finalizing locks the clinical content.
        </p>
      </div>
    </div>
  );
}

function PrescriptionLines({ prescription }: { prescription: PrescriptionDto }) {
  if (prescription.items.length === 0) {
    return <p className="px-4 py-3 text-sm text-slate-500">No medicine lines on this prescription.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <th scope="col" className="px-4 py-2 font-semibold">Medicine</th>
            <th scope="col" className="px-4 py-2 font-semibold">Dosage</th>
            <th scope="col" className="px-4 py-2 font-semibold">Frequency</th>
            <th scope="col" className="px-4 py-2 font-semibold">Duration</th>
            <th scope="col" className="px-4 py-2 font-semibold">Quantity</th>
            <th scope="col" className="px-4 py-2 font-semibold">Instructions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {prescription.items.map((item) => (
            <tr key={item.id}>
              <td className="px-4 py-2.5 font-medium text-slate-900">{item.medicineName}</td>
              <td className="px-4 py-2.5 text-slate-700">{item.dosage || '—'}</td>
              <td className="px-4 py-2.5 text-slate-700">{item.frequency || '—'}</td>
              <td className="px-4 py-2.5 text-slate-700">
                {item.durationDays ? `${item.durationDays} day${item.durationDays === 1 ? '' : 's'}` : '—'}
              </td>
              <td className="px-4 py-2.5 tabular-nums text-slate-700">{item.quantity ?? '—'}</td>
              <td className="max-w-xs px-4 py-2.5 text-slate-600">{item.instructions || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ConsultationDetail() {
  const { id } = useParams<{ id: string }>();
  const consultationId = Number(id);
  const validId = Number.isInteger(consultationId) && consultationId > 0;

  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user, hasPermission } = useAuth();
  const canWrite = hasPermission('CONSULTATION_WRITE');
  const canReadUsers = hasPermission('USER_READ');

  const [section, setSection] = useState<Section>('record');
  const [editing, setEditing] = useState(false);
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const [amendOpen, setAmendOpen] = useState(false);
  const [prescriptionOpen, setPrescriptionOpen] = useState(false);
  const [issueTarget, setIssueTarget] = useState<PrescriptionDto | null>(null);

  const detailQuery = useQuery({
    queryKey: ['consultation', consultationId],
    queryFn: () => getConsultation(consultationId),
    enabled: validId,
  });

  const consultation = detailQuery.data;

  const patientId = consultation?.patientId;
  const doctorId = consultation?.doctorId;

  const patientQuery = useQuery({
    queryKey: ['patient', patientId],
    queryFn: () => {
      if (!patientId) throw new Error('Patient id missing');
      return getPatient(patientId);
    },
    enabled: typeof patientId === 'number',
    retry: false,
  });

  const doctorQuery = useQuery({
    queryKey: ['doctor', doctorId],
    queryFn: () => {
      if (!doctorId) throw new Error('Doctor id missing');
      return getDoctor(doctorId);
    },
    enabled: typeof doctorId === 'number',
    retry: false,
  });

  const doctorUserQuery = useQuery({
    queryKey: ['user', doctorId],
    queryFn: () => {
      if (!doctorId) throw new Error('Doctor id missing');
      return getUser(doctorId);
    },
    enabled:
      typeof doctorId === 'number' &&
      doctorQuery.isError &&
      canReadUsers &&
      doctorId !== user?.id,
    retry: false,
  });

  const prescriptionsQuery = useQuery({
    queryKey: ['prescriptions', patientId],
    queryFn: () => {
      if (!patientId) throw new Error('Patient id missing');
      return listPatientPrescriptions(patientId);
    },
    enabled: typeof patientId === 'number',
  });

  const prescriptions = useMemo(
    () =>
      (prescriptionsQuery.data?.content ?? []).filter(
        (prescription) => prescription.consultationId === consultationId,
      ),
    [prescriptionsQuery.data, consultationId],
  );

  const {
    register: registerEdit,
    handleSubmit: handleEditSubmit,
    reset: resetEdit,
    formState: { errors: editErrors },
  } = useForm<ConsultationEditValues>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      symptoms: '',
      clinicalNotes: '',
      diagnosisSummary: '',
      followUpDate: '',
    },
  });

  const {
    register: registerAmend,
    handleSubmit: handleAmendSubmit,
    reset: resetAmend,
    formState: { errors: amendErrors },
  } = useForm<AmendFormValues>({
    resolver: zodResolver(amendSchema),
    defaultValues: { amendmentReason: '' },
  });

  const updateMutation = useMutation({
    mutationFn: (values: ConsultationEditValues) =>
      updateConsultation(consultationId, {
        symptoms: values.symptoms,
        clinicalNotes: values.clinicalNotes,
        diagnosisSummary: values.diagnosisSummary,
        followUpDate: values.followUpDate || undefined,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['consultation', consultationId], updated);
      void queryClient.invalidateQueries({ queryKey: ['consultations'] });
      toast.success('Draft consultation saved.');
      setEditing(false);
    },
  });

  const finalizeMutation = useMutation({
    mutationFn: () => finalizeConsultation(consultationId),
    onSuccess: (finalized) => {
      queryClient.setQueryData(['consultation', consultationId], finalized);
      void queryClient.invalidateQueries({ queryKey: ['consultations'] });
      toast.success('Consultation finalized and locked.');
      setFinalizeOpen(false);
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });

  const amendMutation = useMutation({
    mutationFn: (values: AmendFormValues) =>
      amendConsultation(consultationId, values.amendmentReason.trim()),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['consultations'] });
      toast.success(`Amendment #${result.consultation.id} created.`);
      setAmendOpen(false);
      navigate(`/branch/consultations/${result.consultation.id}`);
    },
  });

  const issueMutation = useMutation({
    mutationFn: (prescriptionId: number) => issuePrescription(prescriptionId),
    onSuccess: (issued) => {
      void queryClient.invalidateQueries({ queryKey: ['prescriptions'] });
      toast.success(`Prescription #${issued.id} issued to pharmacy.`);
      setIssueTarget(null);
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });

  const doctorName =
    doctorQuery.data?.fullName ??
    doctorUserQuery.data?.fullName ??
    (doctorId && user?.id === doctorId ? user.fullName : null) ??
    (doctorId ? `Doctor #${doctorId}` : '—');

  const patientName = patientQuery.data?.fullName ?? (patientId ? `Patient #${patientId}` : '—');

  const startEditing = () => {
    if (!consultation) return;
    updateMutation.reset();
    resetEdit({
      symptoms: consultation.symptoms ?? '',
      clinicalNotes: consultation.clinicalNotes ?? '',
      diagnosisSummary: consultation.diagnosisSummary ?? '',
      followUpDate: consultation.followUpDate ?? '',
    });
    setEditing(true);
  };

  const openAmend = () => {
    amendMutation.reset();
    resetAmend({ amendmentReason: '' });
    setAmendOpen(true);
  };

  const headerBreadcrumb = [
    { label: 'Consultations', to: '/branch/consultations' },
    { label: consultation ? `#${consultation.id}` : 'Record' },
  ];

  if (!validId) {
    return (
      <div className="space-y-6">
        <PageHeader title="Consultation" breadcrumb={headerBreadcrumb} />
        <ErrorState
          title="Invalid consultation"
          message="The consultation id in the address is not a valid record id."
        />
      </div>
    );
  }

  if (detailQuery.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Consultation" breadcrumb={headerBreadcrumb} />
        <LoadingState label="Loading clinical record…" rows={6} />
      </div>
    );
  }

  if (detailQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Consultation" breadcrumb={headerBreadcrumb} />
        <ErrorState
          title="Unable to load the consultation"
          message={extractErrorMessage(detailQuery.error)}
          onRetry={() => detailQuery.refetch()}
        />
      </div>
    );
  }

  if (!consultation) {
    return (
      <div className="space-y-6">
        <PageHeader title="Consultation" breadcrumb={headerBreadcrumb} />
        <EmptyState
          title="Consultation not found"
          description="The record may have been moved or is outside your branch access."
        />
      </div>
    );
  }

  const isDraft = consultation.status === 'DRAFT';

  return (
    <div className="space-y-6">
      <style media="print">{`
        body * { visibility: hidden; }
        .consultation-print, .consultation-print * { visibility: visible; }
        .consultation-print { position: absolute; left: 0; top: 0; width: 100%; }
        .no-print { display: none !important; }
        @page { margin: 16mm; }
      `}</style>

      <div className="no-print">
        <PageHeader
          title={`Consultation #${consultation.id}`}
          description={`${patientName} · ${doctorName}`}
          breadcrumb={headerBreadcrumb}
          actions={
            <>
              <button type="button" onClick={() => window.print()} className="btn-secondary">
                <Printer className="h-4 w-4" aria-hidden="true" />
                Print
              </button>

              {canWrite && isDraft ? (
                <button
                  type="button"
                  onClick={() => setFinalizeOpen(true)}
                  className="btn-primary"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Finalize
                </button>
              ) : null}

              {canWrite && !isDraft ? (
                <button type="button" onClick={openAmend} className="btn-primary">
                  <FilePenLine className="h-4 w-4" aria-hidden="true" />
                  Amend
                </button>
              ) : null}
            </>
          }
        />
      </div>

      <div className="consultation-print space-y-6">
        <ImmutabilityBanner consultation={consultation} />

        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={consultation.status} />
                <span className="text-xs text-slate-400">Record #{consultation.id}</span>
              </div>
              <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900">
                {patientName}
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">
                {patientQuery.data?.patientNumber ?? 'Patient number unavailable'}
              </p>

              <dl className="mt-4 grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
                <Fact
                  label="Date of birth"
                  value={
                    patientQuery.data?.dateOfBirth
                      ? formatDate(patientQuery.data.dateOfBirth)
                      : '—'
                  }
                />
                <Fact label="Gender" value={patientQuery.data?.gender ?? '—'} />
                <Fact label="Phone" value={patientQuery.data?.phone ?? '—'} />
                <Fact label="Blood group" value={patientQuery.data?.bloodGroup ?? '—'} />
              </dl>

              {patientQuery.data?.allergies ? (
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Allergies: {patientQuery.data.allergies}
                </p>
              ) : null}
            </div>

            <dl className="grid shrink-0 grid-cols-2 gap-x-8 gap-y-3 lg:w-72">
              <Fact label="Doctor" value={doctorName} />
              <Fact
                label="Specialty"
                value={doctorQuery.data?.specialization ?? '—'}
              />
              <Fact label="Encounter date" value={formatDateTime(consultation.createdAt)} />
              <Fact label="Follow-up" value={formatDate(consultation.followUpDate)} />
              <Fact
                label="Finalized"
                value={
                  consultation.finalizedAt ? formatDateTime(consultation.finalizedAt) : '—'
                }
              />
              <Fact label="Updated" value={formatDateTime(consultation.updatedAt)} />
            </dl>
          </div>
        </section>

        <div
          role="tablist"
          aria-label="Consultation sections"
          className="no-print flex items-center gap-1 border-b border-slate-200"
        >
          <button
            type="button"
            role="tab"
            id="consultation-tab-record"
            aria-selected={section === 'record'}
            aria-controls="consultation-panel-record"
            onClick={() => setSection('record')}
            className={
              section === 'record'
                ? 'border-b-2 border-blue-600 px-4 py-2.5 text-sm font-medium text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40'
                : 'border-b-2 border-transparent px-4 py-2.5 text-sm font-medium text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40'
            }
          >
            Clinical record
          </button>

          <button
            type="button"
            role="tab"
            id="consultation-tab-prescriptions"
            aria-selected={section === 'prescriptions'}
            aria-controls="consultation-panel-prescriptions"
            onClick={() => setSection('prescriptions')}
            className={
              section === 'prescriptions'
                ? 'border-b-2 border-blue-600 px-4 py-2.5 text-sm font-medium text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40'
                : 'border-b-2 border-transparent px-4 py-2.5 text-sm font-medium text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40'
            }
          >
            Prescriptions
            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums text-slate-600">
              {prescriptions.length}
            </span>
          </button>
        </div>

        <section
          role="tabpanel"
          id="consultation-panel-record"
          aria-labelledby="consultation-tab-record"
          className={section === 'record' ? 'space-y-4' : 'hidden space-y-4 print:block'}
        >
          <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Clinical record</h2>
              {canWrite && isDraft && !editing ? (
                <button type="button" onClick={startEditing} className="btn-secondary btn-sm print:hidden">
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit record
                </button>
              ) : null}
            </div>

            {editing ? (
              <form
                onSubmit={handleEditSubmit((values) => updateMutation.mutate(values))}
                className="space-y-4 px-5 py-5"
                noValidate
              >
                {updateMutation.isError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{extractErrorMessage(updateMutation.error)}</span>
                  </div>
                ) : null}

                <FormTextarea
                  label="Symptoms"
                  rows={3}
                  disabled={updateMutation.isPending}
                  error={editErrors.symptoms?.message}
                  {...registerEdit('symptoms')}
                />
                <FormTextarea
                  label="Clinical notes"
                  rows={5}
                  disabled={updateMutation.isPending}
                  error={editErrors.clinicalNotes?.message}
                  {...registerEdit('clinicalNotes')}
                />
                <FormTextarea
                  label="Diagnosis summary"
                  rows={2}
                  disabled={updateMutation.isPending}
                  error={editErrors.diagnosisSummary?.message}
                  {...registerEdit('diagnosisSummary')}
                />
                <div className="sm:max-w-xs">
                  <DatePicker
                    label="Follow-up date"
                    disabled={updateMutation.isPending}
                    error={editErrors.followUpDate?.message}
                    {...registerEdit('followUpDate')}
                  />
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    disabled={updateMutation.isPending}
                    className="btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={updateMutation.isPending}
                    className="btn-primary"
                  >
                    {updateMutation.isPending ? (
                      <Loader2
                        className="h-4 w-4 animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                    ) : (
                      <Save className="h-4 w-4" aria-hidden="true" />
                    )}
                    {updateMutation.isPending ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-5 px-5 py-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Symptoms
                  </h3>
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-800">
                    {consultation.symptoms?.trim() || '—'}
                  </p>
                </div>

                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Clinical notes
                  </h3>
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-800">
                    {consultation.clinicalNotes?.trim() || '—'}
                  </p>
                </div>

                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Diagnosis summary
                  </h3>
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-800">
                    {consultation.diagnosisSummary?.trim() || '—'}
                  </p>
                </div>

                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Diagnoses
                  </h3>
                  {consultation.diagnoses.length === 0 ? (
                    <p className="text-sm text-slate-500">No diagnoses recorded.</p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="min-w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                            <th scope="col" className="px-4 py-2 font-semibold">Code</th>
                            <th scope="col" className="px-4 py-2 font-semibold">Description</th>
                            <th scope="col" className="px-4 py-2 font-semibold">Role</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {consultation.diagnoses.map((diagnosis) => (
                            <tr key={diagnosis.id}>
                              <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                                {diagnosis.code?.trim() || '—'}
                              </td>
                              <td className="px-4 py-2.5 text-slate-800">{diagnosis.description}</td>
                              <td className="px-4 py-2.5">
                                {diagnosis.primary ? (
                                  <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-600/20">
                                    Primary
                                  </span>
                                ) : (
                                  <span className="text-xs text-slate-500">Secondary</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        <section
          role="tabpanel"
          id="consultation-panel-prescriptions"
          aria-labelledby="consultation-tab-prescriptions"
          className={
            section === 'prescriptions' ? 'space-y-4' : 'hidden space-y-4 print:block'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Prescriptions</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Drafts are editable in place; issuing makes them available to pharmacy.
              </p>
            </div>

            {canWrite ? (
              <button
                type="button"
                onClick={() => setPrescriptionOpen(true)}
                className="btn-primary btn-sm print:hidden"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New prescription
              </button>
            ) : null}
          </div>

          {prescriptionsQuery.isLoading ? (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <LoadingState label="Loading prescriptions…" rows={3} />
            </div>
          ) : prescriptionsQuery.isError ? (
            <div className="rounded-lg border border-slate-200 bg-white">
              <ErrorState
                title="Unable to load prescriptions"
                message={extractErrorMessage(prescriptionsQuery.error)}
                onRetry={() => prescriptionsQuery.refetch()}
              />
            </div>
          ) : prescriptions.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white">
              <EmptyState
                icon={Pill}
                title="No prescriptions yet"
                description="Draft the first prescription for this encounter."
                action={
                  canWrite ? (
                    <button
                      type="button"
                      onClick={() => setPrescriptionOpen(true)}
                      className="btn-primary btn-sm"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      New prescription
                    </button>
                  ) : null
                }
              />
            </div>
          ) : (
            <div className="space-y-4">
              {prescriptions.map((prescription) => (
                <article
                  key={prescription.id}
                  className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm"
                >
                  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Prescription #{prescription.id}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Created {formatDateTime(prescription.createdAt)}
                        {prescription.issuedAt
                          ? ` · Issued ${formatDateTime(prescription.issuedAt)}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <StatusBadge status={prescription.status} />
                      {canWrite && prescription.status === 'DRAFT' ? (
                        <button
                          type="button"
                          onClick={() => setIssueTarget(prescription)}
                          className="btn-secondary btn-sm print:hidden"
                        >
                          Issue
                        </button>
                      ) : null}
                    </div>
                  </header>

                  <PrescriptionLines prescription={prescription} />

                  {prescription.notes?.trim() ? (
                    <p className="border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
                      <span className="font-medium text-slate-700">Notes: </span>
                      {prescription.notes}
                    </p>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <ConfirmationDialog
        open={finalizeOpen}
        onClose={() => setFinalizeOpen(false)}
        onConfirm={() => finalizeMutation.mutate()}
        title="Finalize consultation"
        message="Finalizing locks the clinical content permanently. Corrections will require an amendment that creates a new record. Continue?"
        confirmLabel="Finalize record"
        loading={finalizeMutation.isPending}
      />

      <Modal
        open={amendOpen}
        onClose={amendMutation.isPending ? () => undefined : () => setAmendOpen(false)}
        title="Amend consultation"
        description="The original record stays immutable; a new amended copy will be opened."
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAmendOpen(false)}
              disabled={amendMutation.isPending}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="consultation-amend-form"
              disabled={amendMutation.isPending}
              className="btn-primary"
            >
              {amendMutation.isPending ? (
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : null}
              {amendMutation.isPending ? 'Amending…' : 'Create amendment'}
            </button>
          </>
        }
      >
        <form
          id="consultation-amend-form"
          onSubmit={handleAmendSubmit((values) => amendMutation.mutate(values))}
          className="space-y-4"
          noValidate
        >
          {amendMutation.isError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{extractErrorMessage(amendMutation.error)}</span>
            </div>
          ) : null}

          <FormTextarea
            label="Amendment reason"
            required
            rows={4}
            placeholder="What changed and why the signed record needs a correction…"
            disabled={amendMutation.isPending}
            error={amendErrors.amendmentReason?.message}
            {...registerAmend('amendmentReason')}
          />

          <p className="text-xs text-slate-500">
            The amended copy carries this reason, points back to record #{consultation.id}, and is
            signed immediately.
          </p>
        </form>
      </Modal>

      <ConfirmationDialog
        open={issueTarget !== null}
        onClose={() => setIssueTarget(null)}
        onConfirm={() => {
          if (issueTarget) issueMutation.mutate(issueTarget.id);
        }}
        title="Issue prescription"
        message={
          issueTarget
            ? `Issue prescription #${issueTarget.id}? Its ${issueTarget.items.length} medicine line(s) become final and available to pharmacy.`
            : ''
        }
        confirmLabel="Issue prescription"
        loading={issueMutation.isPending}
      />

      {canWrite ? (
        <PrescriptionModal
          open={prescriptionOpen}
          onClose={() => setPrescriptionOpen(false)}
          consultationId={consultation.id}
        />
      ) : null}
    </div>
  );
}
