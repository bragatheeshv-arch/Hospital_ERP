import { differenceInYears, isValid, parseISO } from 'date-fns';
import { z } from 'zod';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export const GENDER_OPTIONS = [
  { value: '', label: 'Select gender' },
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'OTHER', label: 'Other' },
];

export const BLOOD_GROUP_OPTIONS = [
  { value: '', label: 'Not recorded' },
  ...BLOOD_GROUPS.map((group) => ({ value: group, label: group })),
];

const optionalPhone = /^[+\d][\d\s\-()]{6,19}$/;

/** Mirrors the backend `IdentifierRequest` (type ≤ 40 chars, value ≤ 80). */
export const identifierSchema = z.object({
  identifierType: z
    .string()
    .trim()
    .min(1, 'Identifier type is required')
    .max(40, 'Identifier type must be 40 characters or fewer'),
  identifierValue: z
    .string()
    .trim()
    .min(1, 'Identifier value is required')
    .max(80, 'Identifier value must be 80 characters or fewer'),
});

export type PatientIdentifierInput = z.infer<typeof identifierSchema>;

/** Free-text types the backend accepts; offered as picker suggestions only. */
export const IDENTIFIER_TYPE_SUGGESTIONS = [
  'NATIONAL_ID',
  'PASSPORT',
  'INSURANCE_ID',
  'DRIVER_LICENSE',
  'VOTER_ID',
  'OTHER',
] as const;

export const patientSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Enter the patient’s full name')
    .max(200, 'Full name must be 200 characters or fewer'),
  dateOfBirth: z
    .string()
    .min(1, 'Date of birth is required')
    .refine((value) => {
      const date = parseISO(value);
      return isValid(date) && date < new Date();
    }, 'Date of birth must be in the past'),
  gender: z
    .string()
    .min(1, 'Select a gender')
    .refine((value) => ['MALE', 'FEMALE', 'OTHER'].includes(value), 'Select a gender'),
  phone: z
    .string()
    .trim()
    .min(7, 'Enter a contact number')
    .max(20, 'Phone must be 20 characters or fewer')
    .regex(optionalPhone, 'Enter a valid phone number'),
  email: z
    .string()
    .trim()
    .max(160, 'Email must be 160 characters or fewer')
    .refine(
      (value) => value === '' || z.string().email().safeParse(value).success,
      'Enter a valid email address',
    ),
  address: z.string().trim().max(400, 'Address must be 400 characters or fewer'),
  emergencyContactName: z.string().trim().max(150, 'Name must be 150 characters or fewer'),
  emergencyContactPhone: z
    .string()
    .trim()
    .max(40, 'Phone must be 40 characters or fewer')
    .refine((value) => value === '' || optionalPhone.test(value), 'Enter a valid phone number'),
  bloodGroup: z.string().trim().max(5, 'Select a blood group'),
  allergies: z.string().trim().max(1000, 'Allergies must be 1000 characters or fewer'),
  identifiers: z.array(identifierSchema).max(10, 'Add at most 10 identifiers'),
});

export type PatientFormValues = z.infer<typeof patientSchema>;

export const EMPTY_PATIENT_FORM: PatientFormValues = {
  fullName: '',
  dateOfBirth: '',
  gender: '',
  phone: '',
  email: '',
  address: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  bloodGroup: '',
  allergies: '',
  identifiers: [],
};

/**
 * Structural source for the edit form. The backend `PatientResponse` carries
 * `fullName` plus `identifiers[]`; the list summary omits both, so every
 * field here stays optional.
 */
export interface PatientFormSource {
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  bloodGroup?: string | null;
  allergies?: string | null;
  identifiers?: Array<{ identifierType?: string | null; identifierValue?: string | null } | null> | null;
}

export function patientDisplayName(patient: {
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}): string {
  if (patient.fullName?.trim()) return patient.fullName;
  return [patient.firstName, patient.lastName].filter(Boolean).join(' ').trim() || 'Unnamed patient';
}

export function patientAge(dateOfBirth: string | null | undefined): string {
  if (!dateOfBirth) return '—';
  const date = parseISO(dateOfBirth);
  if (!isValid(date)) return '—';
  return `${differenceInYears(new Date(), date)} yrs`;
}

export function blankToUndefined(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/** Map a loaded patient onto the edit form, keeping optional fields non-null. */
export function patientToForm(patient: PatientFormSource): PatientFormValues {
  return {
    fullName: patientDisplayName(patient),
    dateOfBirth: patient.dateOfBirth ?? '',
    gender: patient.gender ?? '',
    phone: patient.phone ?? '',
    email: patient.email ?? '',
    address: patient.address ?? '',
    emergencyContactName: patient.emergencyContactName ?? '',
    emergencyContactPhone: patient.emergencyContactPhone ?? '',
    bloodGroup: patient.bloodGroup ?? '',
    allergies: patient.allergies ?? '',
    identifiers: (patient.identifiers ?? []).map((identifier) => ({
      identifierType: identifier?.identifierType ?? '',
      identifierValue: identifier?.identifierValue ?? '',
    })),
  };
}

/** Trim identifier rows and drop any row left blank in the editor. */
export function cleanIdentifiers(
  identifiers: PatientIdentifierInput[] | undefined,
): PatientIdentifierInput[] {
  return (identifiers ?? [])
    .map((identifier) => ({
      identifierType: identifier.identifierType.trim(),
      identifierValue: identifier.identifierValue.trim(),
    }))
    .filter((identifier) => identifier.identifierType !== '' && identifier.identifierValue !== '');
}

/**
 * Build the backend `PatientCreateRequest` / `PatientUpdateRequest` payload
 * (`com.medicalerp.patient.dto.PatientDtos`). On update the backend only
 * replaces identifiers when the list is present, and replacement is total,
 * so callers must send the full current set (the edit form preloads it).
 */
export function toPatientPayload(values: PatientFormValues, branchId: number, active?: boolean) {
  return {
    branchId,
    fullName: values.fullName.trim(),
    dateOfBirth: values.dateOfBirth,
    gender: values.gender,
    phone: values.phone.trim(),
    email: blankToUndefined(values.email),
    address: blankToUndefined(values.address),
    emergencyContactName: blankToUndefined(values.emergencyContactName),
    emergencyContactPhone: blankToUndefined(values.emergencyContactPhone),
    bloodGroup: blankToUndefined(values.bloodGroup),
    allergies: blankToUndefined(values.allergies),
    identifiers: cleanIdentifiers(values.identifiers),
    ...(active === undefined ? {} : { active }),
  };
}
