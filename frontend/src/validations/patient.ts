import { z } from 'zod';
import { optionalEmailSchema, optionalPhoneSchema, pastDateSchema } from './common';

export const patientSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(150, 'Full name is too long'),
  dateOfBirth: pastDateSchema,
  gender: z.enum(['MALE', 'FEMALE', 'OTHER'], {
    required_error: 'Select a gender',
    invalid_type_error: 'Select a gender',
  }),
  phone: optionalPhoneSchema,
  email: optionalEmailSchema,
});

export type PatientFormValues = z.infer<typeof patientSchema>;
