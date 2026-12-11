import { z } from 'zod';
import {
  dateStringSchema,
  emailSchema,
  nonNegativeNumberSchema,
  optionalIdSchema,
  optionalPhoneSchema,
} from './common';

export const employeeSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(150, 'Full name is too long'),
  email: emailSchema,
  phone: optionalPhoneSchema,
  designation: z.string().trim().min(1, 'Designation is required').max(100, 'Designation is too long'),
  departmentId: optionalIdSchema,
  joiningDate: dateStringSchema,
  salary: nonNegativeNumberSchema.optional(),
  employmentType: z.string().trim().max(50, 'Employment type is too long').optional().or(z.literal('')),
});

export type EmployeeFormValues = z.infer<typeof employeeSchema>;
