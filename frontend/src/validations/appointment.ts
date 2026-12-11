import { z } from 'zod';
import { dateStringSchema, idSchema, optionalIdSchema, timeSchema } from './common';

export const appointmentSchema = z.object({
  patientId: idSchema,
  doctorId: idSchema,
  departmentId: optionalIdSchema,
  appointmentDate: dateStringSchema,
  startTime: timeSchema,
  reason: z
    .string()
    .trim()
    .max(500, 'Reason must be 500 characters or fewer')
    .optional()
    .or(z.literal('')),
});

export type AppointmentFormValues = z.infer<typeof appointmentSchema>;
