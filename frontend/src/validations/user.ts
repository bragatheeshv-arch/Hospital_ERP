import { z } from 'zod';
import { emailSchema, optionalPhoneSchema } from './common';

export const userSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(150, 'Full name is too long'),
  email: emailSchema,
  phone: optionalPhoneSchema,
  designation: z.string().trim().min(1, 'Designation is required').max(100, 'Designation is too long'),
  roleCodes: z.array(z.string().min(1)).min(1, 'Assign at least one role'),
  branchIds: z
    .array(z.coerce.number().int().positive())
    .min(1, 'Assign at least one branch'),
});

export type UserFormValues = z.infer<typeof userSchema>;
