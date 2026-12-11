import { useEffect, useState, type FormEvent } from 'react';
import { ClipboardList } from 'lucide-react';
import FormInput from '../../components/FormInput';
import FormSelect from '../../components/FormSelect';
import Modal from '../../components/Modal';
import StatusBadge from '../../components/StatusBadge';
import { extractErrorMessage } from '../../utils/errors';

/**
 * One line of a lab result, shaped to the backend `LabResultLineRequest`
 * (`itemId`, `resultValue`, `resultUnit`, `referenceRange`, `flag`) — see
 * `LabDtos` in the laboratory lane. `flag` carries the `LabItemFlag` values.
 */
export type LabResultFlag = 'NORMAL' | 'HIGH' | 'LOW' | 'CRITICAL';

export interface LabResultLineInput {
  itemId: number;
  resultValue: string;
  resultUnit?: string;
  referenceRange?: string;
  flag?: LabResultFlag | string;
}

/** A request item handed to the editor by the laboratory page. */
export interface ResultEntryItem {
  itemId: number;
  testCode?: string | null;
  testName: string;
  status?: string | null;
  resultValue?: string | null;
  /** Backend name (`LabRequestItemDto.resultUnit`). */
  resultUnit?: string | null;
  /** Frontend DTO alias kept so either payload shape opens cleanly. */
  unit?: string | null;
  referenceRange?: string | null;
  flag?: string | null;
}

export interface ResultEntryModalProps {
  open: boolean;
  onClose: () => void;
  items: ResultEntryItem[];
  /** Resolves on success (modal closes), rejects on failure (modal stays open). */
  onSubmit: (results: LabResultLineInput[]) => Promise<void>;
  requestNumber?: string | null;
  patientLabel?: string | null;
  /** External in-flight state from the owning mutation, when available. */
  submitting?: boolean;
}

interface EditableRow {
  itemId: number;
  testCode: string;
  testName: string;
  status: string;
  resultValue: string;
  unit: string;
  referenceRange: string;
  flag: string;
}

const FLAG_OPTIONS = [
  { value: 'NORMAL', label: 'Normal' },
  { value: 'HIGH', label: 'High' },
  { value: 'LOW', label: 'Low' },
  { value: 'CRITICAL', label: 'Critical' },
];

function toEditableRow(item: ResultEntryItem): EditableRow {
  return {
    itemId: item.itemId,
    testCode: item.testCode ?? '',
    testName: item.testName,
    status: item.status ?? '',
    resultValue: item.resultValue ?? '',
    unit: item.resultUnit ?? item.unit ?? '',
    referenceRange: item.referenceRange ?? '',
    flag: item.flag ?? 'NORMAL',
  };
}

export function ResultEntryModal({
  open,
  onClose,
  items,
  onSubmit,
  requestNumber,
  patientLabel,
  submitting = false,
}: ResultEntryModalProps) {
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<number, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRows(items.map(toEditableRow));
    setFieldErrors({});
    setSubmitError(null);
  }, [open, items]);

  const busy = submitting || saving;

  function updateRow(itemId: number, field: keyof EditableRow, value: string) {
    setRows((current) =>
      current.map((row) => (row.itemId === itemId ? { ...row, [field]: value } : row)),
    );
    setFieldErrors((current) => {
      if (!current[itemId]) return current;
      const next = { ...current };
      delete next[itemId];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const errors: Record<number, string> = {};
    rows.forEach((row) => {
      if (!row.resultValue.trim()) {
        errors[row.itemId] = 'Enter a result value';
      }
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setSubmitError('Enter a result value for every test before saving.');
      return;
    }

    const lines: LabResultLineInput[] = rows.map((row) => ({
      itemId: row.itemId,
      resultValue: row.resultValue.trim(),
      resultUnit: row.unit.trim() || undefined,
      referenceRange: row.referenceRange.trim() || undefined,
      flag: row.flag || undefined,
    }));

    setSaving(true);
    setSubmitError(null);
    try {
      await onSubmit(lines);
      onClose();
    } catch (cause) {
      setSubmitError(extractErrorMessage(cause, 'Could not save the results.'));
    } finally {
      setSaving(false);
    }
  }

  const description = [patientLabel, requestNumber].filter(Boolean).join(' · ') || undefined;

  return (
    <Modal
      open={open}
      onClose={busy ? () => undefined : onClose}
      title="Enter results"
      description={description}
      size="xl"
      footer={
        <>
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="lab-result-entry-form"
            className="btn-primary"
            disabled={busy || rows.length === 0}
          >
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Saving…' : 'Save results'}
          </button>
        </>
      }
    >
      <form id="lab-result-entry-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        {submitError ? (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {submitError}
          </p>
        ) : null}

        {rows.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            This request has no test items to report results for.
          </p>
        ) : (
          rows.map((row) => (
            <section
              key={row.itemId}
              className="rounded-lg border border-slate-200 bg-slate-50 p-4"
              aria-label={`Result for ${row.testName}`}
            >
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{row.testName}</h3>
                {row.testCode ? (
                  <span className="font-mono text-xs text-slate-500">{row.testCode}</span>
                ) : null}
                {row.status ? <StatusBadge status={row.status} /> : null}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormInput
                  label="Result value"
                  required
                  value={row.resultValue}
                  onChange={(event) => updateRow(row.itemId, 'resultValue', event.target.value)}
                  error={fieldErrors[row.itemId]}
                  placeholder="e.g. 13.5"
                  autoComplete="off"
                />
                <FormInput
                  label="Unit"
                  value={row.unit}
                  onChange={(event) => updateRow(row.itemId, 'unit', event.target.value)}
                  placeholder="e.g. g/dL"
                  autoComplete="off"
                />
                <FormInput
                  label="Reference range"
                  value={row.referenceRange}
                  onChange={(event) =>
                    updateRow(row.itemId, 'referenceRange', event.target.value)
                  }
                  placeholder="e.g. 12.0–15.5"
                  autoComplete="off"
                />
                <FormSelect
                  label="Flag"
                  value={row.flag}
                  onChange={(event) => updateRow(row.itemId, 'flag', event.target.value)}
                  options={FLAG_OPTIONS}
                />
              </div>
            </section>
          ))
        )}
      </form>
    </Modal>
  );
}

export default ResultEntryModal;
