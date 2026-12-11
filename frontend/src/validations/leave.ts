import { z } from 'zod';
import { dateStringSchema, idSchema } from './common';

export const leaveSchema = z
  .object({
    employeeId: idSchema,
    leaveType: z.string().trim().min(1, 'Select a leave type'),
    startDate: dateStringSchema,
    endDate: dateStringSchema,
    reason: z
      .string()
      .trim()
      .min(5, 'Reason must be at least 5 characters')
      .max(500, 'Reason must be 500 characters or fewer'),
  })
  .refine(
    (values) =>
      new Date(`${values.endDate}T00:00:00`).getTime() >=
      new Date(`${values.startDate}T00:00:00`).getTime(),
    {
      message: 'End date cannot be before the start date',
      path: ['endDate'],
    },
  );

export type LeaveFormValues = z.infer<typeof leaveSchema>;
