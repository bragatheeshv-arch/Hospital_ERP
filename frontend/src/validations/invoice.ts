import { z } from 'zod';
import {
  idSchema,
  nonNegativeNumberSchema,
  optionalIdSchema,
  positiveIntSchema,
} from './common';

const invoiceItemSchema = z.object({
  itemType: z.string().trim().min(1, 'Select an item type'),
  description: z
    .string()
    .trim()
    .min(1, 'Description is required')
    .max(300, 'Description must be 300 characters or fewer'),
  quantity: positiveIntSchema,
  unitPrice: nonNegativeNumberSchema,
  discountAmount: nonNegativeNumberSchema.optional(),
});

export const invoiceSchema = z.object({
  patientId: idSchema,
  appointmentId: optionalIdSchema,
  consultationId: optionalIdSchema,
  dueDate: z
    .string()
    .optional()
    .or(z.literal(''))
    .refine((value) => !value || !Number.isNaN(new Date(`${value}T00:00:00`).getTime()), {
      message: 'Enter a valid date',
    }),
  notes: z
    .string()
    .trim()
    .max(1000, 'Notes must be 1000 characters or fewer')
    .optional()
    .or(z.literal('')),
  items: z.array(invoiceItemSchema).min(1, 'Add at least one line item'),
  discountAmount: nonNegativeNumberSchema.default(0),
  taxRate: z.coerce
    .number({ required_error: 'Required', invalid_type_error: 'Enter a number' })
    .min(0, 'Tax rate cannot be negative')
    .max(100, 'Tax rate cannot exceed 100')
    .default(0),
});

export type InvoiceFormValues = z.infer<typeof invoiceSchema>;
