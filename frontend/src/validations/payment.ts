import { z } from 'zod';
import { idSchema, positiveNumberSchema } from './common';

export const paymentSchema = z.object({
  invoiceId: idSchema,
  amount: positiveNumberSchema,
  method: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'INSURANCE', 'MOBILE_MONEY', 'CHEQUE', 'OTHER'], {
    required_error: 'Select a payment method',
    invalid_type_error: 'Select a payment method',
  }),
  reference: z
    .string()
    .trim()
    .max(100, 'Reference must be 100 characters or fewer')
    .optional()
    .or(z.literal('')),
  notes: z.string().trim().max(500, 'Notes must be 500 characters or fewer').optional().or(z.literal('')),
});

export type PaymentFormValues = z.infer<typeof paymentSchema>;
