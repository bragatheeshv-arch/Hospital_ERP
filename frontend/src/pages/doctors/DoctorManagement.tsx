import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarClock, Pencil, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDebounce } from '../../hooks/useDebounce';
import { branchesApi } from '../../services/branches';
import { departmentsApi } from '../../services/departments';
import { doctorsApi } from '../../services/doctors';
import { usersApi } from '../../services/users';
import DataTable, { type DataTableColumn } from '../../components/DataTable';
import DatePicker from '../../components/DatePicker';
import ErrorState from '../../components/ErrorState';
import FilterPanel from '../../components/FilterPanel';
import FormInput from '../../components/FormInput';
import FormSelect from '../../components/FormSelect';
import Modal from '../../components/Modal';
import PageHeader from '../../components/PageHeader';
import Pagination from '../../components/Pagination';
import ProtectedAction from '../../components/ProtectedAction';
import SearchBar from '../../components/SearchBar';
import StatusBadge from '../../components/StatusBadge';
import { extractErrorMessage, extractFieldErrors } from '../../utils/errors';
import { formatClockTime, formatCurrency, formatDate, humanize, toDateInputValue } from '../../utils/format';
import { cn } from '../../utils/cn';
import type { PageResponse } from '../../types/api';
import type {
  DepartmentDto,
  DoctorAvailabilityParams,
  DoctorListParams,
  DoctorRequest,
} from '../../types/domain';

/**
 * Field names mirror the backend `DoctorDtos` records (`specialization`,
 * `contactNumber`, `employmentStatus`, `available`); the frontend domain
 * types lag those names, so service payloads/results are cast at the
 * boundary and read through the accessors below.
 */
interface DoctorRow {
  id: number;
  branchId: number;
  departmentId?: number | null;
  departmentName?: string | null;
  userId?: number | null;
  fullName: string;
  specialization?: string | null;
  specialty?: string | null;
  qualification?: string | null;
  contactNumber?: string | null;
  phone?: string | null;
  email?: string | null;
  consultationFee: number;
  employmentStatus?: string | null;
  available?: boolean;
  active?: boolean;
}

interface DoctorSlotRow {
  startTime: string;
  endTime: string;
  booked?: boolean;
  available?: boolean;
}

/** Mirrors `DoctorDtos.DoctorAvailabilityDto` (single-date view). */
interface DoctorAvailabilityRow {
  doctorId: number;
  doctorName?: string | null;
  date?: string | null;
  available: boolean;
  employmentStatus?: string | null;
  slots: DoctorSlotRow[];
}

const EMPLOYMENT_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'ON_LEAVE', label: 'On leave' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'TERMINATED', label: 'Terminated' },
];

const doctorFormSchema = z.object({
  branchId: z.string().trim().min(1, 'Select a branch'),
  departmentId: z.string().trim().min(1, 'Select a department'),
  userId: z.string().trim().optional().or(z.literal('')),
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(200, 'Full name is too long'),
  specialization: z.string().trim().max(120, 'Specialization is too long').optional().or(z.literal('')),
  qualification: z.string().trim().max(160, 'Qualification is too long').optional().or(z.literal('')),
  contactNumber: z.string().trim().max(40, 'Contact number is too long').optional().or(z.literal('')),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address')
    .max(160, 'Email is too long')
    .optional()
    .or(z.literal('')),
  consultationFee: z
    .string()
    .trim()
    .min(1, 'Enter the consultation fee')
    .regex(/^\d+(\.\d{1,2})?$/, 'Enter a fee with up to two decimals')
    .refine((value) => Number(value) <= 9_999_999_999.99, 'Fee is too large'),
  employmentStatus: z.string().trim().min(1, 'Select an employment status').max(30, 'Status is too long'),
  available: z.enum(['true', 'false'], {
    required_error: 'Select availability',
    invalid_type_error: 'Select availability',
  }),
});

type DoctorFormValues = z.infer<typeof doctorFormSchema>;

const EMPTY_DOCTOR_FORM: DoctorFormValues = {
  branchId: '',
  departmentId: '',
  userId: '',
  fullName: '',
  specialization: '',
  qualification: '',
  contactNumber: '',
  email: '',
  consultationFee: '',
  employmentStatus: 'ACTIVE',
  available: 'true',
};

const FORM_FIELDS = Object.keys(doctorFormSchema.shape) as Array<keyof DoctorFormValues>;

function specialtyOf(doctor: DoctorRow): string {
  return doctor.specialization?.trim() || doctor.specialty?.trim() || '—';
}

function contactOf(doctor: DoctorRow): string {
  return doctor.contactNumber?.trim() || doctor.phone?.trim() || '—';
}

function employmentOf(doctor: DoctorRow): string {
  if (doctor.employmentStatus?.trim()) return doctor.employmentStatus.trim().toUpperCase();
  if (doctor.active === false) return 'INACTIVE';
  return 'ACTIVE';
}

function formValuesOf(doctor: DoctorRow): DoctorFormValues {
  return {
    branchId: String(doctor.branchId),
    departmentId: doctor.departmentId ? String(doctor.departmentId) : '',
    userId: doctor.userId ? String(doctor.userId) : '',
    fullName: doctor.fullName,
    specialization: doctor.specialization ?? doctor.specialty ?? '',
    qualification: doctor.qualification ?? '',
    contactNumber: doctor.contactNumber ?? doctor.phone ?? '',
    email: doctor.email ?? '',
    consultationFee:
      doctor.consultationFee !== null && doctor.consultationFee !== undefined
        ? String(doctor.consultationFee)
        : '',
    employmentStatus: doctor.employmentStatus?.trim() || 'ACTIVE',
    available: doctor.available === false || doctor.active === false ? 'false' : 'true',
  };
}

function blankToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export default function DoctorManagement() {
  const { currentBranchId } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const queryClient = useQueryClient();

  const [branchFilter, setBranchFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const size = 20;

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingDoctor, setEditingDoctor] = useState<DoctorRow | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [availabilityDoctor, setAvailabilityDoctor] = useState<DoctorRow | null>(null);
  const [availabilityDate, setAvailabilityDate] = useState(() => toDateInputValue(new Date()));

  const debouncedSearch = useDebounce(search, 350);

  const form = useForm<DoctorFormValues>({
    resolver: zodResolver(doctorFormSchema),
    defaultValues: EMPTY_DOCTOR_FORM,
  });
  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = form;
  const formBranchId = watch('branchId');
  const currentEmploymentStatus = watch('employmentStatus');

  // The header branch switcher pins the roster filter when it changes.
  useEffect(() => {
    if (currentBranchId !== null) {
      setBranchFilter(String(currentBranchId));
      setDepartmentFilter('');
      setPage(0);
    }
  }, [currentBranchId]);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'accessible', 'doctor-filters'],
    queryFn: () => branchesApi.accessible(),
    staleTime: 5 * 60_000,
  });

  const departmentsQuery = useQuery({
    queryKey: ['departments', 'doctor-filter', branchFilter || 'all'],
    queryFn: (): Promise<DepartmentDto[]> =>
      branchFilter ? departmentsApi.list(Number(branchFilter)) : Promise.resolve([]),
    staleTime: 60_000,
  });

  const doctorsQuery = useQuery({
    queryKey: [
      'doctors',
      'management',
      { branchId: branchFilter, departmentId: departmentFilter, search: debouncedSearch, page, size },
    ],
    queryFn: async () => {
      // Backend `GET /doctors` takes `branchId` alongside the shared page params.
      const params = {
        branchId: branchFilter ? Number(branchFilter) : undefined,
        departmentId: departmentFilter ? Number(departmentFilter) : undefined,
        search: debouncedSearch.trim() || undefined,
        page,
        size,
      } as unknown as DoctorListParams;
      const result = await doctorsApi.listDoctors(params);
      return result as unknown as PageResponse<DoctorRow>;
    },
    placeholderData: (previous) => previous,
  });

  const formDepartmentsQuery = useQuery({
    queryKey: ['departments', 'doctor-form', formBranchId || 'none'],
    queryFn: () => departmentsApi.list(Number(formBranchId)),
    enabled: formOpen && formBranchId !== '',
    staleTime: 60_000,
  });

  const linkableUsersQuery = useQuery({
    queryKey: ['users', 'doctor-link', formBranchId || 'all', formOpen],
    queryFn: () =>
      usersApi.list({
        branchId: formBranchId ? Number(formBranchId) : undefined,
        page: 0,
        size: 100,
      }),
    enabled: formOpen,
    staleTime: 60_000,
  });

  const availabilityQuery = useQuery({
    queryKey: ['doctors', 'availability', availabilityDoctor?.id ?? null, availabilityDate],
    queryFn: async () => {
      if (!availabilityDoctor) throw new Error('No doctor selected');
      // Backend availability is a single-date lookup: `GET /doctors/{id}/availability?date=`.
      const params = { date: availabilityDate } as unknown as DoctorAvailabilityParams;
      const result = await doctorsApi.doctorAvailability(availabilityDoctor.id, params);
      return result as unknown as DoctorAvailabilityRow;
    },
    enabled: availabilityDoctor !== null && availabilityDate !== '',
  });

  const saveMutation = useMutation({
    mutationFn: (values: DoctorFormValues) => {
      const payload = {
        branchId: Number(values.branchId),
        departmentId: Number(values.departmentId),
        userId: values.userId ? Number(values.userId) : undefined,
        fullName: values.fullName.trim(),
        specialization: blankToUndefined(values.specialization),
        qualification: blankToUndefined(values.qualification),
        contactNumber: blankToUndefined(values.contactNumber),
        email: blankToUndefined(values.email),
        consultationFee: Number(values.consultationFee),
        employmentStatus: values.employmentStatus.trim(),
        available: values.available === 'true',
      } as unknown as DoctorRequest;
      return editingId !== null
        ? doctorsApi.updateDoctor(editingId, payload)
        : doctorsApi.createDoctor(payload);
    },
    onSuccess: () => {
      const wasEditing = editingId !== null;
      void queryClient.invalidateQueries({ queryKey: ['doctors'] });
      toastSuccess(wasEditing ? 'Doctor updated.' : 'Doctor added.');
      closeForm(true);
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      FORM_FIELDS.forEach((field) => {
        const message = fieldErrors[field];
        if (message) setError(field, { type: 'server', message });
      });
      toastError(extractErrorMessage(error, 'Could not save the doctor.'));
    },
  });

  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);
  const filterDepartments = useMemo(
    () => departmentsQuery.data ?? [],
    [departmentsQuery.data],
  );

  const branchNameById = useMemo(() => {
    const map = new Map<number, string>();
    branches.forEach((branch) => map.set(branch.id, `${branch.name} · ${branch.code}`));
    return map;
  }, [branches]);

  const departmentNameById = useMemo(() => {
    const map = new Map<number, string>();
    filterDepartments.forEach((department) => map.set(department.id, department.name));
    return map;
  }, [filterDepartments]);

  const branchFilterOptions = useMemo(() => {
    const options = branches.map((branch) => ({
      value: String(branch.id),
      label: `${branch.name} · ${branch.code}`,
    }));
    if (
      currentBranchId !== null &&
      !branches.some((branch) => branch.id === currentBranchId)
    ) {
      options.push({ value: String(currentBranchId), label: `Branch #${currentBranchId}` });
    }
    return [{ value: '', label: 'All accessible branches' }, ...options];
  }, [branches, currentBranchId]);

  const branchFormOptions = useMemo(
    () => branchFilterOptions.filter((option) => option.value !== ''),
    [branchFilterOptions],
  );

  const departmentFilterOptions = useMemo(
    () => [
      { value: '', label: 'All departments' },
      ...filterDepartments.map((department) => ({
        value: String(department.id),
        label: department.name,
      })),
    ],
    [filterDepartments],
  );

  const departmentFormOptions = useMemo(
    () =>
      (formDepartmentsQuery.data ?? []).map((department) => ({
        value: String(department.id),
        label: department.name,
      })),
    [formDepartmentsQuery.data],
  );

  const linkableUserOptions = useMemo(() => {
    const users = linkableUsersQuery.data?.content ?? [];
    const options = users.map((user) => ({
      value: String(user.id),
      label: `${user.fullName} · ${user.email}`,
    }));
    // Keep an already-linked account selectable even if the branch-scoped
    // directory page did not include it.
    if (editingDoctor?.userId && !users.some((user) => user.id === editingDoctor.userId)) {
      options.push({
        value: String(editingDoctor.userId),
        label: `${editingDoctor.fullName} · linked user #${editingDoctor.userId}`,
      });
    }
    return [{ value: '', label: 'No linked user' }, ...options];
  }, [linkableUsersQuery.data, editingDoctor]);

  const employmentFormOptions = useMemo(() => {
    const options = [...EMPLOYMENT_OPTIONS];
    if (
      currentEmploymentStatus &&
      !options.some((option) => option.value === currentEmploymentStatus)
    ) {
      options.push({ value: currentEmploymentStatus, label: humanize(currentEmploymentStatus) });
    }
    return options;
  }, [currentEmploymentStatus]);

  const rows = doctorsQuery.data?.content ?? [];
  const totalElements = doctorsQuery.data?.totalElements ?? 0;
  const totalPages =
    doctorsQuery.data?.totalPages ?? Math.max(1, Math.ceil(totalElements / size));

  function resetFilters() {
    setBranchFilter(currentBranchId !== null ? String(currentBranchId) : '');
    setDepartmentFilter('');
    setSearch('');
    setPage(0);
  }

  function changeBranchFilter(next: string) {
    setBranchFilter(next);
    setDepartmentFilter('');
    setPage(0);
  }

  function openCreate() {
    setEditingId(null);
    setEditingDoctor(null);
    reset({
      ...EMPTY_DOCTOR_FORM,
      branchId: branchFilter || (currentBranchId !== null ? String(currentBranchId) : ''),
    });
    setFormOpen(true);
  }

  async function openEdit(doctor: DoctorRow) {
    setEditingId(doctor.id);
    setEditingDoctor(doctor);
    reset(formValuesOf(doctor));
    setFormOpen(true);
    setDetailLoading(true);
    try {
      const full = (await doctorsApi.getDoctor(doctor.id)) as unknown as DoctorRow;
      setEditingDoctor(full);
      reset(formValuesOf(full));
    } catch (error) {
      toastError(extractErrorMessage(error, 'Could not load the full doctor profile.'));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeForm(force = false) {
    if (!force && (saveMutation.isPending || isSubmitting)) return;
    setFormOpen(false);
    setEditingId(null);
    setEditingDoctor(null);
    reset(EMPTY_DOCTOR_FORM);
  }

  function departmentLabel(doctor: DoctorRow): string {
    if (doctor.departmentName?.trim()) return doctor.departmentName;
    if (doctor.departmentId) {
      return departmentNameById.get(doctor.departmentId) ?? `Department #${doctor.departmentId}`;
    }
    return '—';
  }

  const columns: DataTableColumn<DoctorRow>[] = [
    {
      key: 'fullName',
      header: 'Doctor',
      render: (doctor) => (
        <div>
          <p className="font-medium text-slate-900">{doctor.fullName}</p>
          <p className="text-xs text-slate-500">{doctor.email?.trim() || contactOf(doctor)}</p>
        </div>
      ),
    },
    {
      key: 'specialization',
      header: 'Specialization',
      render: (doctor) => <span className="text-slate-700">{specialtyOf(doctor)}</span>,
    },
    {
      key: 'department',
      header: 'Department',
      render: (doctor) => <span className="text-slate-700">{departmentLabel(doctor)}</span>,
    },
    {
      key: 'branchId',
      header: 'Branch',
      render: (doctor) => (
        <span className="text-slate-700">
          {branchNameById.get(doctor.branchId) ?? `Branch #${doctor.branchId}`}
        </span>
      ),
    },
    {
      key: 'consultationFee',
      header: 'Consultation fee',
      render: (doctor) => (
        <span className="font-medium text-slate-900">{formatCurrency(doctor.consultationFee)}</span>
      ),
    },
    {
      key: 'employmentStatus',
      header: 'Employment',
      render: (doctor) => <StatusBadge status={employmentOf(doctor)} />,
    },
    {
      key: 'available',
      header: 'Accepting',
      render: (doctor) =>
        doctor.available === false ? (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-500/20">
            Not accepting
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
            Accepting
          </span>
        ),
    },
  ];

  const availability = availabilityQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doctors"
        description="Branch doctor roster, linked staff accounts, fees and daily availability."
        actions={
          <ProtectedAction permission="DOCTOR_WRITE">
            <button type="button" onClick={openCreate} className="btn-primary">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add doctor
            </button>
          </ProtectedAction>
        }
      />

      <FilterPanel onReset={resetFilters}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="xl:col-span-2">
            <SearchBar
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(0);
              }}
              placeholder="Search by name, specialization or contact number"
            />
          </div>
          <FormSelect
            label="Branch"
            value={branchFilter}
            onChange={(event) => changeBranchFilter(event.target.value)}
            options={branchFilterOptions}
          />
          <FormSelect
            label="Department"
            value={departmentFilter}
            onChange={(event) => {
              setDepartmentFilter(event.target.value);
              setPage(0);
            }}
            options={departmentFilterOptions}
          />
        </div>
      </FilterPanel>

      <DataTable
        columns={columns}
        data={rows}
        rowKey={(doctor) => doctor.id}
        loading={doctorsQuery.isLoading}
        error={doctorsQuery.isError ? extractErrorMessage(doctorsQuery.error) : null}
        onRetry={() => doctorsQuery.refetch()}
        emptyMessage="No doctors match these filters."
        emptyDescription="Try another branch, department or search term."
        actions={(doctor) => (
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setAvailabilityDoctor(doctor);
                setAvailabilityDate(toDateInputValue(new Date()));
              }}
              className="btn-ghost btn-sm"
            >
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              Availability
            </button>
            <ProtectedAction permission="DOCTOR_WRITE">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  void openEdit(doctor);
                }}
                className="btn-ghost btn-sm"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Edit
              </button>
            </ProtectedAction>
          </div>
        )}
      />

      {!doctorsQuery.isError ? (
        <Pagination
          page={page}
          size={size}
          totalElements={totalElements}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      ) : null}

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editingId !== null ? 'Edit doctor' : 'Add doctor'}
        description="Link a staff account, set the department and fee, and record employment status."
        size="lg"
      >
        <form
          onSubmit={handleSubmit((values) => saveMutation.mutate(values))}
          className="space-y-4"
          noValidate
        >
          {detailLoading ? (
            <p className="text-sm text-slate-500">Loading doctor details…</p>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormSelect
              label="Branch"
              required
              disabled={editingId !== null}
              hint={editingId !== null ? 'A doctor cannot move branch; create a new roster entry instead.' : undefined}
              options={[
                { value: '', label: branchesQuery.isLoading ? 'Loading branches…' : 'Select branch' },
                ...branchFormOptions,
              ]}
              error={errors.branchId?.message}
              {...register('branchId', {
                onChange: () => form.setValue('departmentId', ''),
              })}
            />
            <FormSelect
              label="Department"
              required
              options={[
                {
                  value: '',
                  label: formDepartmentsQuery.isLoading
                    ? 'Loading departments…'
                    : 'Select department',
                },
                ...departmentFormOptions,
              ]}
              error={errors.departmentId?.message}
              {...register('departmentId')}
            />
            <FormSelect
              label="Linked user account"
              hint="Optional. One user can be linked to only one doctor profile."
              options={[
                { value: '', label: linkableUsersQuery.isLoading ? 'Loading users…' : 'No linked user' },
                ...linkableUserOptions.slice(1),
              ]}
              error={errors.userId?.message}
              {...register('userId')}
            />
            <FormInput
              label="Full name"
              required
              placeholder="e.g. Dr. Amara Osei"
              error={errors.fullName?.message}
              {...register('fullName')}
            />
            <FormInput
              label="Specialization"
              placeholder="e.g. Cardiology"
              error={errors.specialization?.message}
              {...register('specialization')}
            />
            <FormInput
              label="Qualification"
              placeholder="e.g. MD, DM Cardiology"
              error={errors.qualification?.message}
              {...register('qualification')}
            />
            <FormInput
              label="Contact number"
              type="tel"
              placeholder="+1 555 010 2030"
              error={errors.contactNumber?.message}
              {...register('contactNumber')}
            />
            <FormInput
              label="Email"
              type="email"
              placeholder="doctor@example.com"
              error={errors.email?.message}
              {...register('email')}
            />
            <FormInput
              label="Consultation fee"
              required
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="0.00"
              error={errors.consultationFee?.message}
              {...register('consultationFee')}
            />
            <FormSelect
              label="Employment status"
              required
              options={employmentFormOptions}
              error={errors.employmentStatus?.message}
              {...register('employmentStatus')}
            />
            <FormSelect
              label="Accepting appointments"
              required
              options={[
                { value: 'true', label: 'Accepting appointments' },
                { value: 'false', label: 'Not accepting appointments' },
              ]}
              error={errors.available?.message}
              {...register('available')}
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => closeForm()}
              disabled={saveMutation.isPending || isSubmitting}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending || isSubmitting || detailLoading}
              className="btn-primary"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {saveMutation.isPending || isSubmitting
                ? 'Saving…'
                : editingId !== null
                  ? 'Save changes'
                  : 'Add doctor'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={availabilityDoctor !== null}
        onClose={() => setAvailabilityDoctor(null)}
        title={availabilityDoctor ? `Availability — ${availabilityDoctor.fullName}` : 'Availability'}
        description="Slot template for the selected date, with booked slots marked."
        size="lg"
      >
        {availabilityDoctor ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={employmentOf(availabilityDoctor)} />
              <span className="text-sm text-slate-600">
                {specialtyOf(availabilityDoctor)} · {departmentLabel(availabilityDoctor)}
              </span>
            </div>

            <DatePicker
              label="Date"
              required
              value={availabilityDate}
              onChange={(event) => setAvailabilityDate(event.target.value)}
            />

            {availabilityDate === '' ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                Choose a date to view this doctor&apos;s availability.
              </p>
            ) : availabilityQuery.isLoading ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div key={index} className="skeleton h-16 rounded-lg" aria-hidden="true" />
                ))}
              </div>
            ) : availabilityQuery.isError ? (
              <ErrorState
                error={availabilityQuery.error}
                onRetry={() => availabilityQuery.refetch()}
              />
            ) : availability && availability.available && availability.slots.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {availability.slots.map((slot) => {
                  const booked = slot.booked === true;
                  const closed = !booked && slot.available === false;
                  return (
                    <div
                      key={`${slot.startTime}-${slot.endTime}`}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-3"
                    >
                      <p className="text-sm font-medium text-slate-900">
                        {formatClockTime(slot.startTime)} – {formatClockTime(slot.endTime)}
                      </p>
                      <span
                        className={cn(
                          'mt-2 inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset',
                          booked
                            ? 'bg-red-50 text-red-700 ring-red-600/20'
                            : closed
                              ? 'bg-slate-100 text-slate-600 ring-slate-500/20'
                              : 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
                        )}
                      >
                        {booked ? 'Booked' : closed ? 'Unavailable' : 'Available'}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                Not accepting appointments on{' '}
                {availabilityDate ? formatDate(availabilityDate) : 'this date'}
                {availability?.employmentStatus
                  ? ` (employment status: ${humanize(availability.employmentStatus)})`
                  : ''}
                .
              </p>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
