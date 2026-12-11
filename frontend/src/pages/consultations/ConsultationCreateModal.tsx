import { useEffect, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AlertCircle, Loader2, Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { FormInput } from '../../components/FormInput';
import { FormTextarea } from '../../components/FormTextarea';
import { DatePicker } from '../../components/DatePicker';
import { useToast } from '../../context/ToastContext';
import { extractErrorMessage } from '../../utils/errors';
import { createConsultation } from './api';
import { PatientPicker } from './PatientPicker';
import type {
  ConsultationCreateRequest,
  ConsultationFormValues,
  PatientSummary,
} from './types';

const diagnosisRowSchema = z.object({
  code: z.string().max(40, 'Code is limited to 40 characters'),
  description: z
    .string()
    .trim()
    .min(1, 'Describe the diagnosis')
    .max(500, 'Description is limited to 500 characters'),
});

const formSchema = z.object({
  patientId: z.number().int().positive('Select a patient'),
  symptoms: z
    .string()
    .trim()
    .min(3, 'Record the presenting symptoms')
    .max(2000, 'Symptoms are limited to 2000 characters'),
  clinicalNotes: z.string().max(4000, 'Notes are limited to 4000 characters'),
  followUpDate: z.string(),
  diagnoses: z
    .array(diagnosisRowSchema)
    .min(1, 'Add at least one diagnosis')
    .max(20, 'A consultation carries at most 20 diagnoses'),
});

const DEFAULT_VALUES: ConsultationFormValues = {
  patientId: 0,
  symptoms: '',
  clinicalNotes: '',
  followUpDate: '',
  diagnoses: [{ code: '', description: '' }],
};

export interface ConsultationCreateModalProps {
  open: boolean;
  onClose: () => void;
  branchId: number | null;
}

export function ConsultationCreateModal({
  open,
  onClose,
  branchId,
}: ConsultationCreateModalProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [selectedPatient, setSelectedPatient] = useState<PatientSummary | null>(null);
  const [primaryIndex, setPrimaryIndex] = useState(0);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<ConsultationFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: DEFAULT_VALUES,
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'diagnoses',
  });

  useEffect(() => {
    if (open) {
      reset(DEFAULT_VALUES);
      setSelectedPatient(null);
      setPrimaryIndex(0);
    }
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: (values: ConsultationFormValues) => {
      if (branchId === null) {
        throw new Error('Select a branch before creating a consultation.');
      }

      const ordered = [
        values.diagnoses[primaryIndex] ?? values.diagnoses[0],
        ...values.diagnoses.filter((_, index) => index !== primaryIndex),
      ].filter((row): row is ConsultationFormValues['diagnoses'][number] => Boolean(row));

      const summary = ordered
        .map((row) => row.description.trim())
        .filter(Boolean)
        .join('; ')
        .slice(0, 2000);

      const payload: ConsultationCreateRequest = {
        patientId: values.patientId,
        branchId,
        symptoms: values.symptoms.trim(),
        diagnoses: ordered.map((row, index) => ({
          ...(row.code.trim() ? { code: row.code.trim() } : {}),
          description: row.description.trim(),
          primary: index === 0,
        })),
        ...(values.clinicalNotes.trim()
          ? { clinicalNotes: values.clinicalNotes.trim() }
          : {}),
        ...(summary ? { diagnosisSummary: summary } : {}),
        ...(values.followUpDate ? { followUpDate: values.followUpDate } : {}),
      };

      return createConsultation(payload);
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['consultations'] });
      toast.success(`Consultation #${created.id} created as a draft.`);
      onClose();
    },
  });

  const handleRemoveDiagnosis = (index: number) => {
    remove(index);
    setPrimaryIndex((current) => {
      if (index === current) return 0;
      if (index < current) return current - 1;
      return current;
    });
  };

  const submit = handleSubmit((values) => mutation.mutate(values));

  return (
    <Modal
      open={open}
      onClose={mutation.isPending ? () => undefined : onClose}
      title="New consultation"
      description="The encounter is created as a draft and can be edited until it is finalized."
      size="xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={mutation.isPending}
            className="btn-secondary"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="consultation-create-form"
            disabled={mutation.isPending || branchId === null}
            className="btn-primary"
          >
            {mutation.isPending ? (
              <Loader2
                className="h-4 w-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : null}
            {mutation.isPending ? 'Creating…' : 'Create consultation'}
          </button>
        </>
      }
    >
      <form id="consultation-create-form" onSubmit={submit} className="space-y-5" noValidate>
        {mutation.isError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{extractErrorMessage(mutation.error)}</span>
          </div>
        ) : null}

        {branchId === null ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
            Select an active branch in the header before recording a consultation.
          </div>
        ) : null}

        <div>
          <PatientPicker
            selected={selectedPatient}
            onSelect={(patient) => {
              setSelectedPatient(patient);
              setValue('patientId', patient?.id ?? 0, { shouldValidate: true });
            }}
            branchId={branchId}
            disabled={mutation.isPending}
            autoFocus
          />
          {errors.patientId ? (
            <p role="alert" className="mt-1.5 text-xs text-red-600">
              {errors.patientId.message}
            </p>
          ) : null}
        </div>

        <FormTextarea
          label="Symptoms"
          required
          rows={3}
          placeholder="Presenting complaint, duration, aggravating factors…"
          error={errors.symptoms?.message}
          disabled={mutation.isPending}
          {...register('symptoms')}
        />

        <FormTextarea
          label="Clinical notes"
          rows={4}
          placeholder="Examination findings, assessment, plan…"
          error={errors.clinicalNotes?.message}
          disabled={mutation.isPending}
          {...register('clinicalNotes')}
        />

        <section aria-labelledby="diagnoses-heading">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 id="diagnoses-heading" className="text-sm font-semibold text-slate-900">
                Diagnoses
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Mark exactly one line as the primary diagnosis.
              </p>
            </div>
            <button
              type="button"
              onClick={() => append({ code: '', description: '' })}
              disabled={fields.length >= 20 || mutation.isPending}
              className="btn-secondary btn-sm"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add diagnosis
            </button>
          </div>

          {typeof errors.diagnoses?.message === 'string' ? (
            <p role="alert" className="mt-2 text-xs text-red-600">
              {errors.diagnoses.message}
            </p>
          ) : null}

          <div className="mt-3 space-y-3">
            {fields.map((field, index) => (
              <div
                key={field.id}
                className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-[9rem_1fr_auto_auto] sm:items-end"
              >
                <FormInput
                  label="Code"
                  placeholder="ICD-10"
                  maxLength={40}
                  disabled={mutation.isPending}
                  error={errors.diagnoses?.[index]?.code?.message}
                  {...register(`diagnoses.${index}.code` as const)}
                />

                <FormInput
                  label="Description"
                  placeholder="Primary diagnosis or finding"
                  disabled={mutation.isPending}
                  error={errors.diagnoses?.[index]?.description?.message}
                  {...register(`diagnoses.${index}.description` as const)}
                />

                <label className="flex items-center gap-2 pb-2.5 text-xs font-medium text-slate-600">
                  <input
                    type="radio"
                    name="primary-diagnosis"
                    checked={primaryIndex === index}
                    onChange={() => setPrimaryIndex(index)}
                    disabled={mutation.isPending}
                    className="h-4 w-4 border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Primary
                </label>

                <button
                  type="button"
                  onClick={() => handleRemoveDiagnosis(index)}
                  disabled={fields.length <= 1 || mutation.isPending}
                  className="mb-1.5 inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label={`Remove diagnosis ${index + 1}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </section>

        <div className="sm:max-w-xs">
          <DatePicker
            label="Follow-up date"
            min={new Date().toISOString().slice(0, 10)}
            disabled={mutation.isPending}
            error={errors.followUpDate?.message}
            {...register('followUpDate')}
          />
        </div>
      </form>
    </Modal>
  );
}
