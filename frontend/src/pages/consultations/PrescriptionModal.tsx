import { useEffect } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { AlertCircle, Loader2, Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { FormInput } from '../../components/FormInput';
import { FormTextarea } from '../../components/FormTextarea';
import { useToast } from '../../context/ToastContext';
import { extractErrorMessage } from '../../utils/errors';
import { createPrescription } from './api';
import type { PrescriptionCreateRequest, PrescriptionFormValues } from './types';

const itemSchema = z.object({
  medicineName: z
    .string()
    .trim()
    .min(1, 'Medicine name is required')
    .max(200, 'Medicine name is limited to 200 characters'),
  dosage: z.string().max(100, 'Dosage is limited to 100 characters'),
  frequency: z.string().max(100, 'Frequency is limited to 100 characters'),
  durationDays: z
    .string()
    .refine(
      (value) => value === '' || (/^\d+$/.test(value) && Number(value) > 0),
      'Enter a whole number of days',
    ),
  quantity: z
    .string()
    .refine(
      (value) => value === '' || (/^\d+$/.test(value) && Number(value) >= 0),
      'Enter a whole quantity',
    ),
  instructions: z.string().max(500, 'Instructions are limited to 500 characters'),
});

const formSchema = z.object({
  notes: z.string().max(2000, 'Notes are limited to 2000 characters'),
  items: z
    .array(itemSchema)
    .min(1, 'Add at least one medicine')
    .max(50, 'A prescription carries at most 50 lines'),
});

const EMPTY_ITEM: PrescriptionFormValues['items'][number] = {
  medicineName: '',
  dosage: '',
  frequency: '',
  durationDays: '',
  quantity: '',
  instructions: '',
};

const DEFAULT_VALUES: PrescriptionFormValues = {
  notes: '',
  items: [{ ...EMPTY_ITEM }],
};

export interface PrescriptionModalProps {
  open: boolean;
  onClose: () => void;
  consultationId: number;
}

export function PrescriptionModal({
  open,
  onClose,
  consultationId,
}: PrescriptionModalProps) {
  const toast = useToast();
  const queryClient = useQueryClient();

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<PrescriptionFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: DEFAULT_VALUES,
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'items',
  });

  useEffect(() => {
    if (open) reset(DEFAULT_VALUES);
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: (values: PrescriptionFormValues) => {
      const payload: PrescriptionCreateRequest = {
        ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
        items: values.items.map((item) => ({
          medicineName: item.medicineName.trim(),
          ...(item.dosage.trim() ? { dosage: item.dosage.trim() } : {}),
          ...(item.frequency.trim() ? { frequency: item.frequency.trim() } : {}),
          ...(item.durationDays ? { durationDays: Number(item.durationDays) } : {}),
          ...(item.quantity ? { quantity: Number(item.quantity) } : {}),
          ...(item.instructions.trim() ? { instructions: item.instructions.trim() } : {}),
        })),
      };
      return createPrescription(consultationId, payload);
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['prescriptions'] });
      toast.success(`Prescription #${created.id} created as a draft.`);
      onClose();
    },
  });

  const submit = handleSubmit((values) => mutation.mutate(values));

  return (
    <Modal
      open={open}
      onClose={mutation.isPending ? () => undefined : onClose}
      title="New prescription"
      description="Draft the medicine lines, then issue the prescription from the record."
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
            form="prescription-create-form"
            disabled={mutation.isPending}
            className="btn-primary"
          >
            {mutation.isPending ? (
              <Loader2
                className="h-4 w-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : null}
            {mutation.isPending ? 'Creating…' : 'Create prescription'}
          </button>
        </>
      }
    >
      <form id="prescription-create-form" onSubmit={submit} className="space-y-5" noValidate>
        {mutation.isError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{extractErrorMessage(mutation.error)}</span>
          </div>
        ) : null}

        <section aria-labelledby="prescription-items-heading">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 id="prescription-items-heading" className="text-sm font-semibold text-slate-900">
                Medicines
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Free-text names are accepted; dosage and frequency follow your formulary wording.
              </p>
            </div>
            <button
              type="button"
              onClick={() => append({ ...EMPTY_ITEM })}
              disabled={fields.length >= 50 || mutation.isPending}
              className="btn-secondary btn-sm"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add medicine
            </button>
          </div>

          {typeof errors.items?.message === 'string' ? (
            <p role="alert" className="mt-2 text-xs text-red-600">
              {errors.items.message}
            </p>
          ) : null}

          <div className="mt-3 space-y-4">
            {fields.map((field, index) => (
              <fieldset
                key={field.id}
                className="rounded-lg border border-slate-200 bg-slate-50/60 p-4"
              >
                <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Medicine {index + 1}
                </legend>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <FormInput
                      label="Medicine name"
                      placeholder="Brand or generic name"
                      disabled={mutation.isPending}
                      error={errors.items?.[index]?.medicineName?.message}
                      {...register(`items.${index}.medicineName` as const)}
                    />
                  </div>

                  <FormInput
                    label="Dosage"
                    placeholder="e.g. 1 tablet"
                    disabled={mutation.isPending}
                    error={errors.items?.[index]?.dosage?.message}
                    {...register(`items.${index}.dosage` as const)}
                  />

                  <FormInput
                    label="Frequency"
                    placeholder="e.g. twice daily"
                    disabled={mutation.isPending}
                    error={errors.items?.[index]?.frequency?.message}
                    {...register(`items.${index}.frequency` as const)}
                  />

                  <FormInput
                    label="Duration (days)"
                    type="number"
                    min={1}
                    step={1}
                    disabled={mutation.isPending}
                    error={errors.items?.[index]?.durationDays?.message}
                    {...register(`items.${index}.durationDays` as const)}
                  />

                  <FormInput
                    label="Quantity"
                    type="number"
                    min={0}
                    step={1}
                    disabled={mutation.isPending}
                    error={errors.items?.[index]?.quantity?.message}
                    {...register(`items.${index}.quantity` as const)}
                  />

                  <div className="sm:col-span-2">
                    <FormTextarea
                      label="Instructions"
                      rows={2}
                      placeholder="With food, complete the course…"
                      disabled={mutation.isPending}
                      error={errors.items?.[index]?.instructions?.message}
                      {...register(`items.${index}.instructions` as const)}
                    />
                  </div>
                </div>

                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => remove(index)}
                    disabled={fields.length <= 1 || mutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>
              </fieldset>
            ))}
          </div>
        </section>

        <FormTextarea
          label="Prescription notes"
          rows={2}
          placeholder="Additional directions for the pharmacist…"
          error={errors.notes?.message}
          disabled={mutation.isPending}
          {...register('notes')}
        />
      </form>
    </Modal>
  );
}
