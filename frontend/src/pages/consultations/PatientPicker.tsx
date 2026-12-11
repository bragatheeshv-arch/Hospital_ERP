import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, UserRound, X } from 'lucide-react';
import { useDebounce } from '../../hooks/useDebounce';
import { extractErrorMessage } from '../../utils/errors';
import { formatDate } from '../../utils/format';
import { searchPatients } from './api';
import type { PatientSummary } from './types';

export interface PatientPickerProps {
  selected: PatientSummary | null;
  onSelect: (patient: PatientSummary | null) => void;
  branchId: number | null;
  disabled?: boolean;
  autoFocus?: boolean;
  label?: string;
}

/** Debounced type-ahead over `GET /patients?search=` with an explicit selection. */
export function PatientPicker({
  selected,
  onSelect,
  branchId,
  disabled = false,
  autoFocus = false,
  label = 'Patient',
}: PatientPickerProps) {
  const [term, setTerm] = useState('');
  const debounced = useDebounce(term.trim(), 300);

  const query = useQuery({
    queryKey: ['patient-picker', debounced, branchId],
    queryFn: () => searchPatients(debounced, branchId, 6),
    enabled: !disabled && selected === null && debounced.length >= 2,
    staleTime: 30_000,
  });

  if (selected) {
    return (
      <div>
        <span className="form-label">{label}</span>
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700">
            <UserRound className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-900">{selected.fullName}</p>
            <p className="truncate text-xs text-slate-500">
              {selected.patientNumber}
              {selected.dateOfBirth ? ` · ${formatDate(selected.dateOfBirth)}` : ''}
              {selected.phone ? ` · ${selected.phone}` : ''}
            </p>
          </div>
          {!disabled ? (
            <button
              type="button"
              onClick={() => {
                onSelect(null);
                setTerm('');
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
              aria-label="Clear selected patient"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div>
      <label className="form-label" htmlFor="patient-picker-input">
        {label}
      </label>

      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
          <Search className="h-4 w-4" aria-hidden="true" />
        </span>
        <input
          id="patient-picker-input"
          type="search"
          value={term}
          autoFocus={autoFocus}
          disabled={disabled}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Search by name, number or phone…"
          className="input-field pl-9 [&::-webkit-search-cancel-button]:appearance-none"
          aria-describedby="patient-picker-hint"
        />
      </div>

      <p id="patient-picker-hint" className="mt-1.5 text-xs text-slate-500">
        {disabled
          ? 'Patient selection is unavailable.'
          : debounced.length < 2
            ? 'Type at least two characters to search the registry.'
            : query.isFetching
              ? 'Searching…'
              : 'Select the patient this consultation belongs to.'}
      </p>

      {query.isError ? (
        <p role="alert" className="mt-2 text-xs text-red-600">
          {extractErrorMessage(query.error)}
        </p>
      ) : null}

      {!disabled && debounced.length >= 2 && query.isSuccess ? (
        query.data.content.length === 0 ? (
          <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
            No patient matches “{debounced}”.
          </p>
        ) : (
          <ul className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-sm">
            {query.data.content.map((patient) => (
              <li key={patient.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSelect(patient);
                    setTerm('');
                  }}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:bg-blue-50"
                >
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                    <UserRound className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-900">
                      {patient.fullName}
                    </span>
                    <span className="block truncate text-xs text-slate-500">
                      {patient.patientNumber}
                      {patient.dateOfBirth ? ` · ${formatDate(patient.dateOfBirth)}` : ''}
                      {patient.phone ? ` · ${patient.phone}` : ''}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
