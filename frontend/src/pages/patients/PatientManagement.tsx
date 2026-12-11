import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, type Control, type FieldErrors, type UseFormRegister } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Eye, Pencil, Plus, UserPlus } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { usePagination } from '@/hooks/usePagination';
import { BranchSelector } from '@/components/BranchSelector';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { FormInput } from '@/components/FormInput';
import { FormSelect } from '@/components/FormSelect';
import { FormTextarea } from '@/components/FormTextarea';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { Pagination } from '@/components/Pagination';
import { ProtectedAction } from '@/components/ProtectedAction';
import { SearchBar } from '@/components/SearchBar';
import { StatusBadge } from '@/components/StatusBadge';
import { createPatient, getPatient, listPatients, updatePatient } from '@/services/patients';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';
import { formatDate, humanize } from '@/utils/format';
import type { PatientListParams, PatientRequest, PatientUpdateRequest } from '@/types/domain';
import {
  BLOOD_GROUP_OPTIONS,
  EMPTY_PATIENT_FORM,
  GENDER_OPTIONS,
  patientAge,
  patientDisplayName,
  patientSchema,
  patientToForm,
  toPatientPayload,
  type PatientFormValues,
} from './patientForm';
import IdentifierRows from './IdentifierRows';

/**
 * Row shape of `GET /api/v1/patients` — the backend returns
 * `PatientSummaryDto` (id, branchId, patientNumber, fullName, dateOfBirth,
 * gender, phone, active), so email/createdAt/branchName are not shown here.
 */
interface PatientListRow {
  id: number;
  branchId: number;
  patientNumber: string;
  fullName?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  phone?: string | null;
  active: boolean;
}

/** Row shape of `GET /api/v1/patients/{id}` — backend `PatientResponse`. */
interface PatientDetailRow {
  id: number;
  branchId: number;
  branchName?: string | null;
  patientNumber: string;
  fullName: string;
  dateOfBirth?: string | null;
  gender?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  bloodGroup?: string | null;
  allergies?: string | null;
  active: boolean;
  identifiers?: Array<{
    id?: number;
    branchId?: number;
    identifierType: string;
    identifierValue: string;
  }>;
  createdAt?: string | null;
  updatedAt?: string | null;
}

const formSchema = patientSchema.extend({
  active: z.enum(['true', 'false']),
});

type PatientFormWithActive = z.infer<typeof formSchema>;

const EMPTY_FORM: PatientFormWithActive = { ...EMPTY_PATIENT_FORM, active: 'true' };

type ActiveFilter = 'all' | 'active' | 'inactive';

/**
 * Patient registry: branch-scoped search + active filter, paginated table,
 * and a register/edit modal (identifiers included). Create and update both
 * go through `src/services/patients`; payloads are built to the backend
 * `PatientCreateRequest` / `PatientUpdateRequest` records.
 */
export default function PatientManagement() {
  const { currentBranchId, hasPermission } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<PatientDetailRow | null>(null);
  const [loadingEditId, setLoadingEditId] = useState<number | null>(null);
  const [totalElements, setTotalElements] = useState(0);

  const debouncedSearch = useDebounce(search, 350);
  const canWrite = hasPermission('PATIENT_WRITE');

  const pagination = usePagination({ initialSize: 20, totalElements });
  const { page, size, setPage, setSize, totalPages } = pagination;

  const patientsQuery = useQuery({
    queryKey: ['patients', currentBranchId, page, size, debouncedSearch, activeFilter],
    queryFn: () => {
      const params: PatientListParams & { branchId?: number } = {
        branchId: currentBranchId ?? undefined,
        search: debouncedSearch || undefined,
        active: activeFilter === 'all' ? undefined : activeFilter === 'active',
        page,
        size,
      };
      return listPatients(params);
    },
    enabled: currentBranchId !== null,
    placeholderData: (previous) => previous,
  });

  useEffect(() => {
    setTotalElements(patientsQuery.data?.totalElements ?? 0);
  }, [patientsQuery.data?.totalElements]);

  useEffect(() => {
    setPage(0);
  }, [debouncedSearch, activeFilter, currentBranchId, setPage]);

  const rows = (patientsQuery.data?.content ?? []) as unknown as PatientListRow[];

  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PatientFormWithActive>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY_FORM,
  });

  const saveMutation = useMutation({
    mutationFn: (values: PatientFormWithActive) => {
      if (editingPatient) {
        // `branchId`/`fullName` are required on `PatientUpdateRequest`; fall
        // back to the loaded patient's branch (never the browse branch).
        const payload = toPatientPayload(
          values,
          editingPatient.branchId,
          values.active === 'true',
        ) as unknown as PatientUpdateRequest;
        if (!payload.branchId || !payload.fullName) {
          throw new Error('Patient branch and full name are required to update.');
        }
        return updatePatient(editingPatient.id, payload);
      }
      if (currentBranchId === null) {
        throw new Error('Select a branch before registering a patient.');
      }
      return createPatient(
        toPatientPayload(values, currentBranchId) as unknown as PatientRequest,
      );
    },
    onSuccess: (_data, _values) => {
      void queryClient.invalidateQueries({ queryKey: ['patients'] });
      void queryClient.invalidateQueries({ queryKey: ['branch-dashboard'] });
      toastSuccess(editingPatient ? 'Patient updated.' : 'Patient registered.');
      closeModal();
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      (Object.keys(formSchema.shape) as Array<keyof PatientFormWithActive>).forEach((field) => {
        const message = fieldErrors[field];
        if (message) {
          setError(field, { type: 'server', message });
        }
      });
      toastError(extractErrorMessage(error, 'Could not save the patient.'));
    },
  });

  function openRegister() {
    setEditingPatient(null);
    reset(EMPTY_FORM);
    setModalOpen(true);
  }

  async function openEdit(row: PatientListRow) {
    setLoadingEditId(row.id);
    try {
      const detail = (await getPatient(row.id)) as unknown as PatientDetailRow;
      setEditingPatient(detail);
      reset({ ...patientToForm(detail), active: detail.active ? 'true' : 'false' });
      setModalOpen(true);
    } catch (error) {
      toastError(extractErrorMessage(error, 'Could not load the patient record.'));
    } finally {
      setLoadingEditId(null);
    }
  }

  function closeModal() {
    if (isSubmitting || saveMutation.isPending) return;
    setModalOpen(false);
    setEditingPatient(null);
    reset(EMPTY_FORM);
  }

  function changeFilter(next: ActiveFilter) {
    setActiveFilter(next);
  }

  function changeSearch(next: string) {
    setSearch(next);
  }

  const columns = useMemo<DataTableColumn<PatientListRow>[]>(
    () => [
      {
        key: 'patientNumber',
        header: 'Patient #',
        render: (patient) => (
          <span className="font-mono text-xs font-semibold text-slate-700">{patient.patientNumber || '—'}</span>
        ),
      },
      {
        key: 'name',
        header: 'Name',
        render: (patient) => <p className="font-medium text-slate-900">{patientDisplayName(patient)}</p>,
      },
      {
        key: 'gender',
        header: 'Gender',
        render: (patient) => <span className="text-slate-700">{humanize(patient.gender)}</span>,
      },
      {
        key: 'dateOfBirth',
        header: 'DOB / age',
        render: (patient) => (
          <div>
            <p className="text-slate-700">{formatDate(patient.dateOfBirth)}</p>
            <p className="text-xs text-slate-500">{patientAge(patient.dateOfBirth)}</p>
          </div>
        ),
      },
      {
        key: 'phone',
        header: 'Phone',
        render: (patient) => <span className="text-slate-700">{patient.phone || '—'}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (patient) => <StatusBadge status={patient.active ? 'ACTIVE' : 'INACTIVE'} />,
      },
    ],
    [],
  );

  if (currentBranchId === null) {
    return (
      <div className="space-y-6">
        <PageHeader title="Patients" description="Patient registry for the selected branch." />
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-card">
          <BranchSelector />
        </div>
        <EmptyState title="No branch selected" description="Choose a branch to browse its patients." />
      </div>
    );
  }

  const isEditing = editingPatient !== null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Patients"
        description="Search the registry, review demographics, and register new patients."
        actions={
          <div className="flex items-center gap-3">
            <BranchSelector />
            {canWrite && (
              <ProtectedAction permission="PATIENT_WRITE">
                <button
                  type="button"
                  onClick={openRegister}
                  className="btn-primary"
                >
                  <UserPlus className="h-4 w-4" />
                  Register patient
                </button>
              </ProtectedAction>
            )}
          </div>
        }
      />

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:max-w-md">
          <SearchBar
            value={search}
            onChange={changeSearch}
            placeholder="Search by name, phone or patient number"
          />
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="patient-status-filter" className="text-sm text-slate-600">
            Status
          </label>
          <select
            id="patient-status-filter"
            value={activeFilter}
            onChange={(event) => changeFilter(event.target.value as ActiveFilter)}
            className="select-field"
          >
            <option value="all">All patients</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
      </div>

      <div className="space-y-3">
        <DataTable<PatientListRow>
          columns={columns}
          data={rows}
          rowKey={(patient) => patient.id}
          loading={patientsQuery.isLoading || patientsQuery.isFetching}
          error={patientsQuery.isError ? extractErrorMessage(patientsQuery.error) : null}
          onRetry={() => patientsQuery.refetch()}
          emptyMessage="No patients match these filters."
          emptyDescription="Adjust the search or status filter, or register the first patient."
          onRowClick={(patient) => navigate(`/branch/patients/${patient.id}`)}
          actions={(patient) => (
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                aria-label={`View ${patientDisplayName(patient)}`}
                onClick={(event) => {
                  event.stopPropagation();
                  navigate(`/branch/patients/${patient.id}`);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
              >
                <Eye className="h-4 w-4" />
              </button>
              {canWrite && (
                <button
                  type="button"
                  aria-label={`Edit ${patientDisplayName(patient)}`}
                  disabled={loadingEditId === patient.id}
                  onClick={(event) => {
                    event.stopPropagation();
                    void openEdit(patient);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {loadingEditId === patient.id ? 'Loading…' : 'Edit'}
                </button>
              )}
            </div>
          )}
        />
        <Pagination
          page={page}
          size={size}
          totalElements={patientsQuery.data?.totalElements ?? 0}
          totalPages={totalPages}
          onPageChange={setPage}
          onSizeChange={setSize}
        />
      </div>

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={isEditing ? 'Edit patient' : 'Register patient'}
        description={
          isEditing
            ? `${editingPatient.patientNumber} · identifiers replace the current set on save`
            : 'Demographics and branch identifiers for the new patient record'
        }
        size="lg"
      >
        <form onSubmit={handleSubmit((values) => saveMutation.mutate(values))} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormInput
              label="Full name"
              placeholder="e.g. Amina Yusuf"
              error={errors.fullName?.message}
              {...register('fullName')}
            />
            <FormInput
              label="Date of birth"
              type="date"
              max={new Date().toISOString().slice(0, 10)}
              error={errors.dateOfBirth?.message}
              {...register('dateOfBirth')}
            />
            <FormSelect
              label="Gender"
              options={GENDER_OPTIONS}
              error={errors.gender?.message}
              {...register('gender')}
            />
            <FormInput
              label="Phone"
              type="tel"
              placeholder="+1 555 010 2030"
              error={errors.phone?.message}
              {...register('phone')}
            />
            <FormInput
              label="Email"
              type="email"
              placeholder="patient@example.com"
              error={errors.email?.message}
              {...register('email')}
            />
            <FormSelect
              label="Blood group"
              options={BLOOD_GROUP_OPTIONS}
              error={errors.bloodGroup?.message}
              {...register('bloodGroup')}
            />
            {isEditing && (
              <FormSelect
                label="Status"
                options={[
                  { value: 'true', label: 'Active' },
                  { value: 'false', label: 'Inactive' },
                ]}
                error={errors.active?.message}
                {...register('active')}
              />
            )}
          </div>

          <FormTextarea
            label="Address"
            rows={2}
            placeholder="Street, city, state"
            error={errors.address?.message}
            {...register('address')}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormInput
              label="Emergency contact name"
              placeholder="Next of kin"
              error={errors.emergencyContactName?.message}
              {...register('emergencyContactName')}
            />
            <FormInput
              label="Emergency contact phone"
              type="tel"
              placeholder="+1 555 010 2031"
              error={errors.emergencyContactPhone?.message}
              {...register('emergencyContactPhone')}
            />
          </div>

          <FormTextarea
            label="Allergies"
            rows={2}
            placeholder="Penicillin, latex…"
            error={errors.allergies?.message}
            {...register('allergies')}
          />

          {/* `active` lives outside patientSchema; the identifiers field shape is shared. */}
          <IdentifierRows
            control={control as unknown as Control<PatientFormValues>}
            register={register as unknown as UseFormRegister<PatientFormValues>}
            errors={errors as unknown as FieldErrors<PatientFormValues>}
          />

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={closeModal}
              disabled={isSubmitting || saveMutation.isPending}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || saveMutation.isPending}
              className="btn-primary"
            >
              <Plus className="h-4 w-4" />
              {saveMutation.isPending
                ? isEditing
                  ? 'Saving…'
                  : 'Registering…'
                : isEditing
                  ? 'Save changes'
                  : 'Register patient'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
