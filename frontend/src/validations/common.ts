import { z } from 'zod';

/**
 * Field primitives shared by the domain schemas.
 *
 * Dates arrive as `YYYY-MM-DD` strings and times as `HH:mm[:ss]` because the
 * forms bind directly to `<input type="date">` / `<input type="time">`.
 */

export const optionalEmailSchema = z
  .string()
  .trim()
  .email('Enter a valid email address')
  .optional()
  .or(z.literal(''));

export const emailSchema = z.string().trim().min(1, 'Email is required').email('Enter a valid email address');

const PHONE_CHARS = /^[+0-9()\-\s]+$/;

function digitCount(value: string): number {
  return value.replace(/\D/g, '').length;
}

function isValidPhone(value: string): boolean {
  return PHONE_CHARS.test(value) && digitCount(value) >= 7 && digitCount(value) <= 15;
}

/** Optional phone: empty is allowed, otherwise 7–15 digits with common separators. */
export const optionalPhoneSchema = z
  .string()
  .trim()
  .optional()
  .refine((value) => !value || isValidPhone(value), {
    message: 'Enter a valid phone number (7-15 digits)',
  });

export const phoneSchema = z
  .string()
  .trim()
  .min(1, 'Phone number is required')
  .refine(isValidPhone, { message: 'Enter a valid phone number (7-15 digits)' });

/** Required numeric id coming from a select — coerces the string option value. */
export const idSchema = z.coerce
  .number({ required_error: 'Required', invalid_type_error: 'Required' })
  .int('Must be a whole number')
  .positive('Required');

/** Optional numeric id; the empty `<option value="">` maps to `undefined`. */
export const optionalIdSchema = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? undefined : value),
  z.coerce.number().int('Must be a whole number').positive('Required').optional(),
);

export const dateStringSchema = z
  .string()
  .min(1, 'Date is required')
  .refine((value) => !Number.isNaN(new Date(`${value}T00:00:00`).getTime()), {
    message: 'Enter a valid date',
  });

export function isPastDate(value: string): boolean {
  if (!value) return false;
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return parsed.getTime() < today.getTime();
}

export const pastDateSchema = dateStringSchema.refine(isPastDate, {
  message: 'Date must be in the past',
});

export const timeSchema = z
  .string()
  .min(1, 'Time is required')
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Use HH:mm');

export const nonNegativeNumberSchema = z.coerce
  .number({ required_error: 'Required', invalid_type_error: 'Enter a number' })
  .min(0, 'Must be zero or greater');

export const positiveNumberSchema = z.coerce
  .number({ required_error: 'Required', invalid_type_error: 'Enter a number' })
  .positive('Must be greater than zero');

export const positiveIntSchema = z.coerce
  .number({ required_error: 'Required', invalid_type_error: 'Enter a number' })
  .int('Must be a whole number')
  .positive('Must be greater than zero');
