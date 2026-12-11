import { z } from 'zod';
import { idSchema, optionalIdSchema, positiveIntSchema } from './common';

const prescriptionItemSchema = z.object({
  medicineId: optionalIdSchema,
  medicineName: z.string().trim().min(1, 'Medicine is required').max(200, 'Name is too long'),
  dosage: z.string().trim().min(1, 'Dosage is required').max(100, 'Dosage is too long'),
  frequency: z.string().trim().min(1, 'Frequency is required').max(100, 'Frequency is too long'),
  durationDays: positiveIntSchema.optional(),
  quantity: positiveIntSchema.optional(),
  instructions: z
    .string()
    .trim()
    .max(500, 'Instructions must be 500 characters or fewer')
    .optional()
    .or(z.literal('')),
});

export const prescriptionSchema = z.object({
  consultationId: idSchema,
  patientId: idSchema,
  doctorId: optionalIdSchema,
  notes: z
    .string()
    .trim()
    .max(1000, 'Notes must be 1000 characters or fewer')
    .optional()
    .or(z.literal('')),
  items: z.array(prescriptionItemSchema).min(1, 'Add at least one medicine'),
});

export type PrescriptionFormValues = z.infer<typeof prescriptionSchema>;
