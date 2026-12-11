import { z } from 'zod';
import { idSchema } from './common';

export const inventoryAdjustmentSchema = z.object({
  medicineId: idSchema,
  quantityDelta: z.coerce
    .number({ required_error: 'Required', invalid_type_error: 'Enter a number' })
    .int('Must be a whole number')
    .refine((value) => value !== 0, { message: 'Adjustment cannot be zero' }),
  reason: z
    .string()
    .trim()
    .min(5, 'Reason must be at least 5 characters')
    .max(500, 'Reason must be 500 characters or fewer'),
});

export type InventoryAdjustmentFormValues = z.infer<typeof inventoryAdjustmentSchema>;
