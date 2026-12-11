import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CircleSlash, Eye, Pencil, Plus } from 'lucide-react';
import { API_V1, http } from '@/api/client';
import type { PageResponse } from '@/types/api';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { formatCurrency, formatDate, toDateInputValue } from '@/utils/format';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';
import {
  BranchSelector,
  ConfirmationDialog,
  DataTable,
  DatePicker,
  ErrorState,
  FilterPanel,
  FormInput,
  FormSelect,
  LoadingState,
  Modal,
  PageHeader,
  Pagination,
  ProtectedAction,
  SearchBar,
  StatusBadge,
  type DataTableColumn,
} from '../../components';
import {
  createEmployee,
  getEmployee,
  listDepartments,
  setEmployeeStatus,
  updateEmployee,
} from './api';
import { EMPLOYMENT_STATUS_OPTIONS, GENDER_OPTIONS, type Employee } from './types';

/**
 * Staff register. Contracts mirror `HrDtos`:
 * - the list DTO (`EmployeeDto`) deliberately has NO salary field, so the
 *   table never renders one;
 * - salary exists only on the detail DTO (`EmployeeDetailDto`), returned by
 *   `GET /hr/employees/{id}` to callers holding `SALARY_READ`. The detail
 *   view renders a salary row only when the API actually returned a value.
 */
interface StaffEmployeeQuery {
  branchId?: number;
  departmentId?: number;
  status?: string;
  search?: string;
  page: number;
  size: number;
}

/**
 * `pages/hr/api.ts` `EmployeeQuery` does not forward `departmentId`, although
 * `EmployeeController.search` accepts it. Fetch through the same typed client
 * with the full backend parameter set instead of editing `api.ts` here.
 */
function listStaffEmployees(query: StaffEmployeeQuery): Promise<PageResponse<Employee>> {
  const params: Record<string, string | number> = { page: query.page, size: query.size };
  if (query.branchId !== undefined) params.branchId = query.branchId;
  if (query.departmentId !== undefined) params.departmentId = query.departmentId;
  if (query.status) params.status = query.status;
  if (query.search) params.search = query.search;
  return http.get<PageResponse<Employee>>(`${API_V1}/hr/employees`, { params });
}

function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
): void {
  for (const [path, message] of Object.entries(extractFieldErrors(error))) {
    setError(path as FieldPath<T>, { type: 'server', message });
  }
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/;

/* ------------------------------------------------------------------ */
/* Employee form                                                       */
/* ------------------------------------------------------------------ */

/**
 * Local schema shaped to `CreateEmployeeRequest` / `UpdateEmployeeRequest`.
 * (`src/validations/employee.ts` does not fit these DTOs: it requires an
 * email the backend treats as optional and carries an `employmentType`
 * field the HR API does not accept.)
 */
const employeeSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter the full name').max(150, 'Keep it under 150 characters'),
    email: z
      .string()
      .trim()
      .max(160, 'Keep the email under 160 characters')
      .refine((value) => value === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'Enter a valid email'),
    phone: z.string().trim().max(40, 'Keep the phone under 40 characters'),
    gender: z.string(),
    dateOfBirth: z.string().refine((value) => value === '' || DATE_PATTERN.test(value), 'Use a valid date'),
    departmentId: z.string(),
    designation: z.string().trim().max(100, 'Keep it under 100 characters'),
    employmentStatus: z.enum(['ACTIVE', 'ON_LEAVE', 'SUSPENDED', 'TERMINATED']),
    joiningDate: z.string().regex(DATE_PATTERN, 'Joining date is required'),
    salary: z
      .string()
      .refine((value) => value === '' || MONEY_PATTERN.test(value), 'Enter an amount with 2 decimals'),
  })
  .superRefine((value, ctx) => {
    if (
      value.dateOfBirth &&
      DATE_PATTERN.test(value.dateOfBirth) &&
      value.dateOfBirth >= toDateInputValue(new Date())
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dateOfBirth'],
        message: 'Date of birth must be in the past',
      });
    }
  });

type EmployeeFormValues = z.infer<typeof employeeSchema>;

function formValuesFrom(employee: Employee | null): EmployeeFormValues {
  const status = EMPLOYMENT_STATUS_OPTIONS.find((option) => option.value === employee?.employmentStatus)?.value;
  return {
    fullName: employee?.fullName ?? '',
    email: employee?.email ?? '',
    phone: employee?.phone ?? '',
    gender: employee?.gender ?? '',
    dateOfBirth: employee?.dateOfBirth ?? '',
    departmentId: employee?.departmentId ? String(employee.departmentId) : '',
    designation: employee?.designation ?? '',
    employmentStatus: status ?? 'ACTIVE',
    joiningDate: employee?.joiningDate ?? '',
    // List rows never carry salary; only the detail fetch below may fill this.
    salary:
      employee?.salary !== null && employee?.salary !== undefined ? String(employee.salary) : '',
  };
}

function EmployeeFormModal({
  branchId,
  employee,
  canReadSalary,
  onClose,
}: {
  branchId: number;
  employee: Employee | null;
  canReadSalary: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const departmentsQuery = useQuery({
    queryKey: ['departments', 'options', branchId],
    queryFn: () => listDepartments(branchId),
    staleTime: 5 * 60_000,
  });

  // Editing loads the detail view so the form starts from exactly what the
  // API returned — including salary, but only when the detail DTO has one.
  const detailQuery = useQuery({
    queryKey: ['hr', 'employee-detail', employee?.id],
    queryFn: () => {
      if (!employee) throw new Error('No employee selected');
      return getEmployee(employee.id);
    },
    enabled: employee !== null,
    staleTime: 60_000,
  });

  const form = useForm<EmployeeFormValues>({
    resolver: zodResolver(employeeSchema),
    defaultValues: formValuesFrom(employee),
  });
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = form;

  const appliedDetailId = useRef<number | null>(null);
  useEffect(() => {
    const detail = detailQuery.data;
    if (detail && appliedDetailId.current !== detail.id) {
      appliedDetailId.current = detail.id;
      reset(formValuesFrom(detail));
    }
  }, [detailQuery.data, reset]);

  const departments = departmentsQuery.data?.content ?? [];
  const departmentOptions = [
    { value: '', label: 'Unassigned' },
    ...departments.map((department) => ({ value: String(department.id), label: department.name })),
  ];

  const mutation = useMutation({
    mutationFn: (values: EmployeeFormValues) => {
      const body = {
        branchId,
        fullName: values.fullName.trim(),
        email: values.email.trim() || undefined,
        phone: values.phone.trim() || undefined,
        gender: values.gender || undefined,
        dateOfBirth: values.dateOfBirth || undefined,
        departmentId: values.departmentId ? Number(values.departmentId) : undefined,
        designation: values.designation.trim() || undefined,
        employmentStatus: values.employmentStatus,
        joiningDate: values.joiningDate,
        // The server rejects a non-null salary without SALARY_READ, so the
        // field is only ever sent to callers holding that permission.
        salary: canReadSalary && values.salary !== '' ? values.salary : undefined,
      };
      return employee ? updateEmployee(employee.id, body) : createEmployee(body);
    },
    onSuccess: (saved) => {
      toast.success(employee ? `${saved.fullName} updated.` : `${saved.fullName} added.`);
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      onClose();
    },
    onError: (error) => {
      toast.error(extractErrorMessage(error));
      applyServerErrors(error, setError);
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={employee ? `Edit employee · ${employee.employeeNumber}` : 'New employee'}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button type="submit" form="staff-employee-form" className="btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : employee ? 'Save changes' : 'Create employee'}
          </button>
        </>
      }
    >
      <form
        id="staff-employee-form"
        className="space-y-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
        noValidate
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <FormInput
            label="Full name"
            required
            error={errors.fullName?.message}
            {...register('fullName')}
          />
          <FormInput
            label="Designation"
            error={errors.designation?.message}
            {...register('designation')}
          />
          <FormInput label="Email" type="email" error={errors.email?.message} {...register('email')} />
          <FormInput label="Phone" error={errors.phone?.message} {...register('phone')} />
          <Controller
            control={control}
            name="gender"
            render={({ field }) => (
              <FormSelect
                label="Gender"
                options={[{ value: '', label: 'Not specified' }, ...GENDER_OPTIONS]}
                value={field.value}
                name={field.name}
                onBlur={field.onBlur}
                onChange={(event) => field.onChange(event.target.value)}
                error={errors.gender?.message}
              />
            )}
          />
          <DatePicker
            label="Date of birth"
            error={errors.dateOfBirth?.message}
            {...register('dateOfBirth')}
          />
          <Controller
            control={control}
            name="departmentId"
            render={({ field }) => (
              <FormSelect
                label="Department"
                options={departmentOptions}
                value={field.value}
                name={field.name}
                onBlur={field.onBlur}
                onChange={(event) => field.onChange(event.target.value)}
                error={errors.departmentId?.message}
                disabled={departmentsQuery.isPending}
              />
            )}
          />
          <Controller
            control={control}
            name="employmentStatus"
            render={({ field }) => (
              <FormSelect
                label="Employment status"
                options={EMPLOYMENT_STATUS_OPTIONS}
                value={field.value}
                name={field.name}
                onBlur={field.onBlur}
                onChange={(event) => field.onChange(event.target.value)}
                error={errors.employmentStatus?.message}
              />
            )}
          />
          <DatePicker
            label="Joining date"
            required
            error={errors.joiningDate?.message}
            {...register('joiningDate')}
          />
          {canReadSalary ? (
            <FormInput
              label="Salary"
              inputMode="decimal"
              placeholder="0.00"
              hint={
                employee && detailQuery.isPending ? 'Loading the current salary…' : undefined
              }
              error={errors.salary?.message}
              {...register('salary')}
            />
          ) : null}
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Employee detail                                                     */
/* ------------------------------------------------------------------ */

function EmployeeDetailModal({
  employeeId,
  canWrite,
  onClose,
  onEdit,
  onChangeStatus,
}: {
  employeeId: number;
  canWrite: boolean;
  onClose: () => void;
  onEdit: (employee: Employee) => void;
  onChangeStatus: (employee: Employee) => void;
}) {
  const detailQuery = useQuery({
    queryKey: ['hr', 'employee-detail', employeeId],
    queryFn: () => getEmployee(employeeId),
    staleTime: 60_000,
  });

  const detail = detailQuery.data;
  // Salary appears ONLY when this detail response actually carried one
  // (`EmployeeDetailDto` — gated server-side by SALARY_READ). The list DTO
  // has no salary key, and no value is invented here.
  const returnedSalary =
    detail && detail.salary !== null && detail.salary !== undefined ? detail.salary : null;

  const rows: Array<[string, string]> = detail
    ? [
        ['Employee number', detail.employeeNumber],
        ['Full name', detail.fullName],
        ['Branch', detail.branchName ?? '—'],
        ['Department', detail.departmentName ?? '—'],
        ['Designation', detail.designation || '—'],
        ['Gender', detail.gender ?? '—'],
        ['Date of birth', detail.dateOfBirth ? formatDate(detail.dateOfBirth) : '—'],
        ['Email', detail.email ?? '—'],
        ['Phone', detail.phone ?? '—'],
        ['Joining date', formatDate(detail.joiningDate)],
        ['Record active', detail.active === false ? 'No' : 'Yes'],
      ]
    : [];

  return (
    <Modal
      open
      onClose={onClose}
      title={detail ? `${detail.fullName} · ${detail.employeeNumber}` : 'Employee detail'}
      description={detail ? String(detail.employmentStatus).replace(/_/g, ' ') : undefined}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
          {canWrite && detail ? (
            <>
              <button type="button" className="btn-secondary" onClick={() => onChangeStatus(detail)}>
                Change status
              </button>
              <button type="button" className="btn-primary" onClick={() => onEdit(detail)}>
                Edit employee
              </button>
            </>
          ) : null}
        </>
      }
    >
      {detailQuery.isPending ? (
        <LoadingState label="Loading employee detail…" />
      ) : detailQuery.isError ? (
        <ErrorState
          title="Could not load this employee"
          error={detailQuery.error}
          onRetry={() => void detailQuery.refetch()}
        />
      ) : detail ? (
        <div className="space-y-5">
          <StatusBadge status={String(detail.employmentStatus)} />
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
                <dd className="mt-0.5 text-sm text-slate-900">{value}</dd>
              </div>
            ))}
            {returnedSalary !== null ? (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Salary</dt>
                <dd className="mt-0.5 text-sm tabular-nums text-slate-900">
                  {formatCurrency(returnedSalary)}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
      ) : null}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Status change                                                       */
/* ------------------------------------------------------------------ */

function StatusChangeModal({
  employee,
  onClose,
}: {
  employee: Employee;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState<string>(
    EMPLOYMENT_STATUS_OPTIONS.some((option) => option.value === employee.employmentStatus)
      ? String(employee.employmentStatus)
      : 'ACTIVE',
  );
  const [confirming, setConfirming] = useState(false);

  const mutation = useMutation({
    mutationFn: () => setEmployeeStatus(employee.id, status),
    onSuccess: (saved) => {
      toast.success(
        `${saved.fullName} is now ${String(saved.employmentStatus).replace(/_/g, ' ').toLowerCase()}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      onClose();
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={`Change status · ${employee.fullName}`}
        description={`Current status: ${String(employee.employmentStatus).replace(/_/g, ' ')}`}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={status === employee.employmentStatus}
              onClick={() => setConfirming(true)}
            >
              Continue
            </button>
          </>
        }
      >
        <FormSelect
          label="New status"
          options={EMPLOYMENT_STATUS_OPTIONS}
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        />
      </Modal>

      <ConfirmationDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => mutation.mutate()}
        title="Confirm status change"
        message={`Set ${employee.fullName} to ${status.replace(/_/g, ' ').toLowerCase()}? This changes their access to new work immediately.`}
        confirmLabel="Change status"
        destructive={status === 'TERMINATED' || status === 'SUSPENDED'}
        loading={mutation.isPending}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function StaffPage() {
  const { currentBranchId, hasPermission } = useAuth();
  const canWrite = hasPermission('HR_WRITE');
  const canReadSalary = hasPermission('SALARY_READ');

  const [searchInput, setSearchInput] = useState('');
  const search = useDebounce(searchInput, 300);
  const [departmentId, setDepartmentId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [statusTarget, setStatusTarget] = useState<Employee | null>(null);

  // Department options are branch-scoped, so a branch switch clears the
  // department filter (a department from the previous branch matches nobody).
  useEffect(() => {
    setDepartmentId('');
  }, [currentBranchId]);

  useEffect(() => {
    setPage(0);
  }, [search, status, departmentId, size, currentBranchId]);

  const departmentsQuery = useQuery({
    queryKey: ['departments', 'options', currentBranchId],
    queryFn: () => {
      if (currentBranchId === null) throw new Error('No branch selected');
      return listDepartments(currentBranchId);
    },
    enabled: currentBranchId !== null,
    staleTime: 5 * 60_000,
  });

  const query = useMemo<StaffEmployeeQuery>(
    () => ({
      branchId: currentBranchId ?? undefined,
      departmentId: departmentId ? Number(departmentId) : undefined,
      status: status || undefined,
      search: search.trim() || undefined,
      page,
      size,
    }),
    [currentBranchId, departmentId, status, search, page, size],
  );

  const employeesQuery = useQuery({
    queryKey: ['hr', 'staff-employees', query],
    queryFn: () => listStaffEmployees(query),
    placeholderData: keepPreviousData,
  });

  const rows = employeesQuery.data?.content ?? [];
  const departmentOptions = [
    { value: '', label: 'All departments' },
    ...(departmentsQuery.data?.content ?? []).map((department) => ({
      value: String(department.id),
      label: department.name,
    })),
  ];

  // No salary column: the list DTO never carries salary (see file header).
  const columns = useMemo<DataTableColumn<Employee>[]>(
    () => [
      {
        key: 'employeeNumber',
        header: 'Employee #',
        render: (employee) => (
          <span className="font-medium text-slate-900">{employee.employeeNumber}</span>
        ),
      },
      {
        key: 'fullName',
        header: 'Name',
        render: (employee) => (
          <div>
            <p className="text-slate-900">{employee.fullName}</p>
            {employee.email ? <p className="text-xs text-slate-500">{employee.email}</p> : null}
          </div>
        ),
      },
      {
        key: 'designation',
        header: 'Designation',
        render: (employee) => employee.designation || '—',
      },
      {
        key: 'departmentName',
        header: 'Department',
        render: (employee) => employee.departmentName ?? '—',
      },
      {
        key: 'employmentStatus',
        header: 'Status',
        render: (employee) => <StatusBadge status={String(employee.employmentStatus)} />,
      },
      {
        key: 'joiningDate',
        header: 'Joined',
        render: (employee) => formatDate(employee.joiningDate),
      },
    ],
    [],
  );

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff"
        description="Employee records for the current branch."
        actions={
          <>
            <BranchSelector />
            <ProtectedAction permission="HR_WRITE">
              <button
                type="button"
                className="btn-primary"
                disabled={currentBranchId === null}
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New employee
              </button>
            </ProtectedAction>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          {employeesQuery.data?.totalElements ?? 0} employees
          {currentBranchId === null ? ' across your accessible branches' : ' on this branch'}.
        </p>
      </div>

      <FilterPanel
        onReset={() => {
          setSearchInput('');
          setDepartmentId('');
          setStatus('');
          setPage(0);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <SearchBar
              value={searchInput}
              onChange={setSearchInput}
              placeholder="Search name, employee number, email or phone…"
            />
          </div>
          <div>
            <label htmlFor="staff-department" className="form-label">
              Department
            </label>
            <select
              id="staff-department"
              className="select-field"
              value={departmentId}
              onChange={(event) => setDepartmentId(event.target.value)}
              disabled={currentBranchId === null || departmentsQuery.isPending}
            >
              {departmentOptions.map((option) => (
                <option key={option.value || 'all'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="staff-status" className="form-label">
              Status
            </label>
            <select
              id="staff-status"
              className="select-field"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">All statuses</option>
              {EMPLOYMENT_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </FilterPanel>

      <DataTable
        columns={columns}
        data={rows}
        rowKey={(employee) => employee.id}
        loading={employeesQuery.isPending}
        error={employeesQuery.isError ? extractErrorMessage(employeesQuery.error) : null}
        onRetry={() => void employeesQuery.refetch()}
        emptyMessage="No employees match these filters"
        emptyDescription="Adjust the search, department or status filter."
        actions={(employee) => (
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              className="btn-ghost btn-sm"
              aria-label={`View ${employee.fullName}`}
              title="View detail"
              onClick={() => setDetailId(employee.id)}
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
            </button>
            {canWrite ? (
              <>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  aria-label={`Edit ${employee.fullName}`}
                  title="Edit"
                  onClick={() => {
                    setEditing(employee);
                    setFormOpen(true);
                  }}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  aria-label={`Change status for ${employee.fullName}`}
                  title="Change status"
                  onClick={() => setStatusTarget(employee)}
                >
                  <CircleSlash className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            ) : null}
          </div>
        )}
      />

      {(employeesQuery.data?.totalElements ?? 0) > 0 ? (
        <Pagination
          page={page}
          size={size}
          totalElements={employeesQuery.data?.totalElements ?? 0}
          totalPages={employeesQuery.data?.totalPages ?? 1}
          onPageChange={setPage}
          onSizeChange={(nextSize) => {
            setSize(nextSize);
            setPage(0);
          }}
        />
      ) : null}

      {formOpen && currentBranchId !== null ? (
        <EmployeeFormModal
          branchId={currentBranchId}
          employee={editing}
          canReadSalary={canReadSalary}
          onClose={closeForm}
        />
      ) : null}

      {detailId !== null ? (
        <EmployeeDetailModal
          employeeId={detailId}
          canWrite={canWrite}
          onClose={() => setDetailId(null)}
          onEdit={(employee) => {
            setDetailId(null);
            setEditing(employee);
            setFormOpen(true);
          }}
          onChangeStatus={(employee) => {
            setDetailId(null);
            setStatusTarget(employee);
          }}
        />
      ) : null}

      {statusTarget ? (
        <StatusChangeModal employee={statusTarget} onClose={() => setStatusTarget(null)} />
      ) : null}
    </div>
  );
}
