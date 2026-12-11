import { z } from 'zod';
import { dateStringSchema, idSchema, optionalIdSchema } from './common';

const diagnosisSchema = z.object({
  code: z.string().trim().max(30, 'Code is too long').optional().or(z.literal('')),
  description: z
    .string()
    .trim()
    .min(3, 'Describe the diagnosis')
    .max(500, 'Description must be 500 characters or fewer'),
});

export const consultationSchema = z.object({
  patientId: idSchema,
  appointmentId: optionalIdSchema,
  doctorId: optionalIdSchema,
  visitDate: dateStringSchema,
  symptoms: z
    .string()
    .trim()
    .min(5, 'Symptoms must be at least 5 characters')
    .max(2000, 'Symptoms must be 2000 characters or fewer'),
  clinicalNotes: z
    .string()
    .trim()
    .min(1, 'Clinical notes are required')
    .max(5000, 'Clinical notes must be 5000 characters or fewer'),
  diagnoses: z.array(diagnosisSchema).min(1, 'Add at least one diagnosis'),
  followUpDate: z
    .string()
    .optional()
    .or(z.literal(''))
    .refine((value) => !value || !Number.isNaN(new Date(`${value}T00:00:00`).getTime()), {
      message: 'Enter a valid date',
    }),
});

export type ConsultationFormValues = z.infer<typeof consultationSchema>;
