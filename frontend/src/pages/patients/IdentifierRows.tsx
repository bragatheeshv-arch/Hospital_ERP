import {
  useFieldArray,
  type Control,
  type FieldErrors,
  type UseFormRegister,
} from 'react-hook-form';
import { Plus, X } from 'lucide-react';
import { IDENTIFIER_TYPE_SUGGESTIONS, type PatientFormValues } from './patientForm';

export interface IdentifierRowsProps {
  control: Control<PatientFormValues>;
  register: UseFormRegister<PatientFormValues>;
  errors: FieldErrors<PatientFormValues>;
}

/**
 * Dynamic identifier editor for the register/edit patient forms. Rows follow
 * the backend contract: type + value per identifier, unique within a branch.
 * On update the submitted list replaces the stored set wholesale, so the
 * edit form preloads the patient's current identifiers into these rows.
 */
export default function IdentifierRows({ control, register, errors }: IdentifierRowsProps) {
  const { fields, append, remove } = useFieldArray({ control, name: 'identifiers' });
  const listId = 'patient-identifier-types';

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-medium text-slate-700">Identifiers</p>
        <button
          type="button"
          onClick={() => append({ identifierType: '', identifierValue: '' })}
          disabled={fields.length >= 10}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Plus className="h-3 w-3" /> Add identifier
        </button>
      </div>
      <p className="mb-3 text-xs text-slate-500">
        National ID, passport or insurance numbers registered at this branch. Each type + value pair must
        be unique at the branch.
      </p>

      <datalist id={listId}>
        {IDENTIFIER_TYPE_SUGGESTIONS.map((suggestion) => (
          <option key={suggestion} value={suggestion} />
        ))}
      </datalist>

      {fields.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
          No identifiers recorded yet.
        </p>
      ) : (
        <ul className="space-y-2">
          {fields.map((field, index) => (
            <li key={field.id} className="flex flex-col gap-1">
              <div className="flex items-start gap-2">
                <div className="w-36 shrink-0">
                  <input
                    {...register(`identifiers.${index}.identifierType`)}
                    list={listId}
                    placeholder="Type"
                    aria-label={`Identifier ${index + 1} type`}
                    className="input-field"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <input
                    {...register(`identifiers.${index}.identifierValue`)}
                    placeholder="Identifier value"
                    aria-label={`Identifier ${index + 1} value`}
                    className="input-field"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => remove(index)}
                  aria-label={`Remove identifier ${index + 1}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {(errors.identifiers?.[index]?.identifierType?.message ||
                errors.identifiers?.[index]?.identifierValue?.message) && (
                <p className="text-xs text-red-600">
                  {errors.identifiers?.[index]?.identifierType?.message ??
                    errors.identifiers?.[index]?.identifierValue?.message}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
