import { z } from 'zod';
import { idSchema } from './common';

export const departmentSchema = z.object({
  branchId: idSchema,
  name: z.string().trim().min(2, 'Department name is required').max(120, 'Name is too long'),
  code: z.string().trim().min(1, 'Code is required').max(20, 'Code is too long'),
  kind: z.string().trim().min(1, 'Select a department kind'),
});

export type DepartmentFormValues = z.infer<typeof departmentSchema>;
