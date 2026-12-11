import { z } from 'zod';
import { optionalEmailSchema, phoneSchema } from './common';

export const branchSchema = z.object({
  name: z.string().trim().min(2, 'Branch name is required').max(120, 'Name is too long'),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,12}$/, 'Use 2-12 uppercase letters, digits or hyphens'),
  address: z.string().trim().min(1, 'Address is required').max(300, 'Address is too long'),
  city: z.string().trim().min(1, 'City is required').max(100, 'City is too long'),
  contactNumber: phoneSchema,
  email: optionalEmailSchema,
});

export type BranchFormValues = z.infer<typeof branchSchema>;
