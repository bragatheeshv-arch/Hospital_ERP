import { z } from 'zod';
import { nonNegativeNumberSchema } from './common';

export const medicineSchema = z.object({
  name: z.string().trim().min(2, 'Medicine name is required').max(200, 'Name is too long'),
  category: z.string().trim().min(1, 'Select a category'),
  form: z.string().trim().min(1, 'Select a dosage form'),
  strength: z.string().trim().min(1, 'Strength is required').max(50, 'Strength is too long'),
  reorderLevel: z.coerce
    .number({ required_error: 'Required', invalid_type_error: 'Enter a number' })
    .int('Must be a whole number')
    .min(0, 'Reorder level cannot be negative'),
  unitPrice: nonNegativeNumberSchema,
  genericName: z
    .string()
    .trim()
    .max(200, 'Generic name is too long')
    .optional()
    .or(z.literal('')),
  brand: z.string().trim().max(150, 'Brand is too long').optional().or(z.literal('')),
});

export type MedicineFormValues = z.infer<typeof medicineSchema>;
