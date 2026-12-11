import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  CalendarCheck,
  CalendarDays,
  Check,
  CircleSlash,
  Pencil,
  Plus,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { formatCurrency, formatDate } from '@/utils/format';
import { extractErrorMessage as getErrorMessage, extractFieldErrors } from '@/utils/errors';
import { DashboardCard } from '../../components/DashboardCard';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { SearchBar } from '../../components/SearchBar';
import { Pagination } from '../../components/Pagination';
import { Modal } from '../../components/Modal';
import { ConfirmationDialog } from '../../components/ConfirmationDialog';
import { FormInput } from '../../components/FormInput';
import { FormSelect } from '../../components/FormSelect';
import { FormTextarea } from '../../components/FormTextarea';
import { DatePicker } from '../../components/DatePicker';
import { StatusBadge } from '../../components/StatusBadge';
import { FilterPanel } from '../../components/FilterPanel';
import { PageHeader } from '../../components/PageHeader';
import { ProtectedAction } from '../../components/ProtectedAction';
import {
  cancelLeave,
  createEmployee,
  createLeave,
  decideLeave,
  getHrSummary,
  listDepartments,
  listEmployees,
  listLeaves,
  setEmployeeStatus,
  updateEmployee,
} from './api';
import {
  EMPLOYMENT_STATUS_OPTIONS,
  GENDER_OPTIONS,
  isActiveEmployee,
  leaveDayCount,
  LEAVE_STATUS_OPTIONS,
  LEAVE_TYPE_OPTIONS,
  type Employee,
  type Leave,
} from './types';

type Tab = 'employees' | 'leave';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/;

function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
): void {
  for (const [path, message] of Object.entries(extractFieldErrors(error))) {
    setError(path as FieldPath<T>, { type: 'server', message });
  }
}

/* ------------------------------------------------------------------ */
/* Employee form                                                       */
/* ------------------------------------------------------------------ */

const employeeSchema = z.object({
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
  designation: z.string().trim().min(1, 'Enter the designation').max(100, 'Keep it under 100 characters'),
  employmentStatus: z.enum(['ACTIVE', 'ON_LEAVE', 'SUSPENDED', 'TERMINATED']),
  joiningDate: z.string().regex(DATE_PATTERN, 'Joining date is required'),
  salary: z
    .string()
    .refine((value) => value === '' || MONEY_PATTERN.test(value), 'Enter an amount with 2 decimals'),
});

type EmployeeFormValues = z.infer<typeof employeeSchema>;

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

  const initialStatus =
    EMPLOYMENT_STATUS_OPTIONS.find((option) => option.value === employee?.employmentStatus)?.value ??
    'ACTIVE';

  const form = useForm<EmployeeFormValues>({
    resolver: zodResolver(employeeSchema),
    defaultValues: {
      fullName: employee?.fullName ?? '',
      email: employee?.email ?? '',
      phone: employee?.phone ?? '',
      gender: employee?.gender ?? '',
      dateOfBirth: employee?.dateOfBirth ?? '',
      departmentId: employee?.departmentId ? String(employee.departmentId) : '',
      designation: employee?.designation ?? '',
      employmentStatus: initialStatus,
      joiningDate: employee?.joiningDate ?? '',
      salary: employee?.salary !== null && employee?.salary !== undefined ? String(employee.salary) : '',
    },
  });

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = form;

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
        designation: values.designation.trim(),
        employmentStatus: values.employmentStatus,
        joiningDate: values.joiningDate,
        salary: canReadSalary && values.salary !== '' ? values.salary : undefined,
      };
      return employee
        ? updateEmployee(employee.id, body)
        : createEmployee(body);
    },
    onSuccess: (saved) => {
      toast.success(employee ? `${saved.fullName} updated.` : `${saved.fullName} added.`);
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      onClose();
    },
    onError: (error) => {
      toast.error(getErrorMessage(error));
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
          <button type="submit" form="employee-form" className="btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : employee ? 'Save changes' : 'Create employee'}
          </button>
        </>
      }
    >
      <form
        id="employee-form"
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
            required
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
    employee.employmentStatus === 'TERMINATED' ? 'TERMINATED' : 'ACTIVE',
  );
  const [confirming, setConfirming] = useState(false);

  const mutation = useMutation({
    mutationFn: () => setEmployeeStatus(employee.id, status),
    onSuccess: (saved) => {
      toast.success(`${saved.fullName} is now ${String(saved.employmentStatus).replace(/_/g, ' ').toLowerCase()}.`);
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      onClose();
    },
    onError: (error) => toast.error(getErrorMessage(error)),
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
/* Employees tab                                                       */
/* ------------------------------------------------------------------ */

function EmployeesTab({
  branchId,
  canWrite,
  canReadSalary,
}: {
  branchId: number | null;
  canWrite: boolean;
  canReadSalary: boolean;
}) {
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounce(searchInput, 300);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [statusTarget, setStatusTarget] = useState<Employee | null>(null);

  useEffect(() => {
    setPage(0);
  }, [search, status, size]);

  const query = useMemo(
    () => ({
      branchId: branchId ?? undefined,
      status: status || undefined,
      search: search.trim() || undefined,
      page,
      size,
    }),
    [branchId, status, search, page, size],
  );

  const employeesQuery = useQuery({
    queryKey: ['hr', 'employees', query],
    queryFn: () => listEmployees(query),
    placeholderData: keepPreviousData,
  });

  const rows = employeesQuery.data?.content ?? [];

  const columns = useMemo<DataTableColumn<Employee>[]>(() => {
    const base: DataTableColumn<Employee>[] = [
      {
        key: 'employeeNumber',
        header: 'Employee #',
        render: (employee) => <span className="font-medium text-slate-900">{employee.employeeNumber}</span>,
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
      { key: 'designation', header: 'Designation' },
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
    ];

    if (canReadSalary) {
      base.push({
        key: 'salary',
        header: 'Salary',
        className: 'text-right',
        render: (employee) => (
          <span className="tabular-nums">{formatCurrency(employee.salary ?? null)}</span>
        ),
      });
    }

    return base;
  }, [canReadSalary]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          {employeesQuery.data?.totalElements ?? 0} employees on this branch.
        </p>
        <ProtectedAction permission="HR_WRITE">
          <button
            type="button"
            className="btn-primary"
            disabled={branchId === null}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New employee
          </button>
        </ProtectedAction>
      </div>

      <FilterPanel
        onReset={() => {
          setSearchInput('');
          setStatus('');
          setPage(0);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <SearchBar
              value={searchInput}
              onChange={setSearchInput}
              placeholder="Search name, employee number or email…"
            />
          </div>
          <div>
            <label htmlFor="employee-status" className="form-label">
              Status
            </label>
            <select
              id="employee-status"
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
        error={employeesQuery.isError ? getErrorMessage(employeesQuery.error) : null}
        onRetry={() => void employeesQuery.refetch()}
        emptyMessage="No employees match these filters"
        emptyDescription="Adjust the search or status filter."
        actions={
          canWrite
            ? (employee) => (
                <div className="flex items-center justify-end gap-1">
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
                </div>
              )
            : undefined
        }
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

      {formOpen && branchId !== null ? (
        <EmployeeFormModal
          branchId={branchId}
          employee={editing}
          canReadSalary={canReadSalary}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
        />
      ) : null}

      {statusTarget ? (
        <StatusChangeModal employee={statusTarget} onClose={() => setStatusTarget(null)} />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Leave request                                                       */
/* ------------------------------------------------------------------ */

const leaveSchema = z
  .object({
    employeeId: z.string().min(1, 'Select an employee'),
    leaveType: z.enum(['ANNUAL', 'SICK', 'UNPAID', 'MATERNITY', 'OTHER']),
    startDate: z.string().regex(DATE_PATTERN, 'Start date is required'),
    endDate: z.string().regex(DATE_PATTERN, 'End date is required'),
    reason: z.string().trim().min(3, 'Give a reason').max(500, 'Keep the reason under 500 characters'),
  })
  .superRefine((value, ctx) => {
    if (DATE_PATTERN.test(value.startDate) && DATE_PATTERN.test(value.endDate)) {
      if (value.endDate < value.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endDate'],
          message: 'End date cannot be before the start date',
        });
      }
    }
  });

type LeaveFormValues = z.infer<typeof leaveSchema>;

function LeaveRequestModal({
  branchId,
  onClose,
}: {
  branchId: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const employeesQuery = useQuery({
    queryKey: ['hr', 'employee-options', branchId],
    queryFn: () => listEmployees({ branchId, page: 0, size: 200 }),
    staleTime: 60_000,
  });

  const form = useForm<LeaveFormValues>({
    resolver: zodResolver(leaveSchema),
    defaultValues: {
      employeeId: '',
      leaveType: 'ANNUAL',
      startDate: '',
      endDate: '',
      reason: '',
    },
  });
  const {
    register,
    control,
    handleSubmit,
    watch,
    setError,
    formState: { errors },
  } = form;

  const startDate = watch('startDate');
  const endDate = watch('endDate');
  const requestedDays = leaveDayCount(startDate, endDate);

  const activeEmployees = (employeesQuery.data?.content ?? []).filter(isActiveEmployee);
  const employeeOptions = [
    { value: '', label: employeesQuery.isPending ? 'Loading employees…' : 'Select an employee' },
    ...activeEmployees.map((employee) => ({
      value: String(employee.id),
      label: `${employee.fullName} · ${employee.employeeNumber}`,
    })),
  ];

  const mutation = useMutation({
    mutationFn: (values: LeaveFormValues) =>
      createLeave({
        employeeId: Number(values.employeeId),
        leaveType: values.leaveType,
        startDate: values.startDate,
        endDate: values.endDate,
        reason: values.reason.trim(),
      }),
    onSuccess: (leave) => {
      toast.success(`Leave request submitted for ${leave.employeeName}.`);
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      onClose();
    },
    onError: (error) => {
      toast.error(getErrorMessage(error));
      applyServerErrors(error, setError);
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Request leave"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button type="submit" form="leave-request-form" className="btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Submitting…' : 'Submit request'}
          </button>
        </>
      }
    >
      <form
        id="leave-request-form"
        className="space-y-3"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
        noValidate
      >
        <Controller
          control={control}
          name="employeeId"
          render={({ field }) => (
            <FormSelect
              label="Employee"
              required
              options={employeeOptions}
              value={field.value}
              name={field.name}
              onBlur={field.onBlur}
              onChange={(event) => field.onChange(event.target.value)}
              error={errors.employeeId?.message}
              disabled={employeesQuery.isPending}
            />
          )}
        />
        <Controller
          control={control}
          name="leaveType"
          render={({ field }) => (
            <FormSelect
              label="Leave type"
              required
              options={LEAVE_TYPE_OPTIONS}
              value={field.value}
              name={field.name}
              onBlur={field.onBlur}
              onChange={(event) => field.onChange(event.target.value)}
              error={errors.leaveType?.message}
            />
          )}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <DatePicker label="Start date" required error={errors.startDate?.message} {...register('startDate')} />
          <DatePicker label="End date" required error={errors.endDate?.message} {...register('endDate')} />
        </div>
        <p className="text-xs text-slate-500">
          {requestedDays > 0 ? `${requestedDays} calendar day${requestedDays === 1 ? '' : 's'} requested.` : 'Choose both dates to see the duration.'}
        </p>
        <FormTextarea
          label="Reason"
          required
          rows={3}
          error={errors.reason?.message}
          {...register('reason')}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Leave decision                                                      */
/* ------------------------------------------------------------------ */

function LeaveDecisionModal({
  leave,
  decision,
  onClose,
}: {
  leave: Leave;
  decision: 'approve' | 'reject';
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState('');

  const mutation = useMutation({
    mutationFn: () => decideLeave(leave.id, decision, note),
    onSuccess: (saved) => {
      toast.success(
        `${saved.employeeName}'s ${String(saved.leaveType).toLowerCase()} leave was ${decision === 'approve' ? 'approved' : 'rejected'}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      onClose();
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={`${decision === 'approve' ? 'Approve' : 'Reject'} leave · ${leave.employeeName}`}
      description={`${String(leave.leaveType).replace(/_/g, ' ')} · ${formatDate(leave.startDate)} – ${formatDate(leave.endDate)} (${leave.days} day${leave.days === 1 ? '' : 's'})`}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button
            type="button"
            className={decision === 'approve' ? 'btn-primary' : 'btn-danger'}
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending
              ? 'Saving…'
              : decision === 'approve'
                ? 'Approve leave'
                : 'Reject leave'}
          </button>
        </>
      }
    >
      <FormTextarea
        label="Decision note"
        rows={3}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        hint="Shared with the employee on the leave record."
      />
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Leave tab                                                           */
/* ------------------------------------------------------------------ */

function LeaveTab({
  branchId,
  canWrite,
  canApprove,
}: {
  branchId: number | null;
  canWrite: boolean;
  canApprove: boolean;
}) {
  const [status, setStatus] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [requestOpen, setRequestOpen] = useState(false);
  const [decision, setDecision] = useState<{ leave: Leave; mode: 'approve' | 'reject' } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Leave | null>(null);

  useEffect(() => {
    setPage(0);
  }, [status, employeeId, size]);

  const query = useMemo(
    () => ({
      branchId: branchId ?? undefined,
      status: status || undefined,
      employeeId: employeeId ? Number(employeeId) : undefined,
      page,
      size,
    }),
    [branchId, status, employeeId, page, size],
  );

  const leavesQuery = useQuery({
    queryKey: ['hr', 'leaves', query],
    queryFn: () => listLeaves(query),
    placeholderData: keepPreviousData,
  });

  const employeesQuery = useQuery({
    queryKey: ['hr', 'employee-options', branchId],
    queryFn: () => listEmployees({ branchId: branchId ?? undefined, page: 0, size: 200 }),
    staleTime: 60_000,
  });

  const rows = leavesQuery.data?.content ?? [];
  const employeeOptions = [
    { value: '', label: 'All employees' },
    ...(employeesQuery.data?.content ?? []).map((employee) => ({
      value: String(employee.id),
      label: employee.fullName,
    })),
  ];

  const queryClient = useQueryClient();
  const toast = useToast();

  const cancelMutation = useMutation({
    mutationFn: (leave: Leave) => cancelLeave(leave.id),
    onSuccess: (leave) => {
      toast.success(`Leave request for ${leave.employeeName} cancelled.`);
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      setCancelTarget(null);
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const columns = useMemo<DataTableColumn<Leave>[]>(
    () => [
      {
        key: 'employeeName',
        header: 'Employee',
        render: (leave) => (
          <div>
            <p className="text-slate-900">{leave.employeeName}</p>
            {leave.employeeNumber ? (
              <p className="text-xs text-slate-500">{leave.employeeNumber}</p>
            ) : null}
          </div>
        ),
      },
      {
        key: 'leaveType',
        header: 'Type',
        render: (leave) => String(leave.leaveType).replace(/_/g, ' ').toLowerCase(),
      },
      { key: 'startDate', header: 'From', render: (leave) => formatDate(leave.startDate) },
      { key: 'endDate', header: 'To', render: (leave) => formatDate(leave.endDate) },
      {
        key: 'days',
        header: 'Days',
        className: 'text-right',
        render: (leave) => <span className="tabular-nums">{leave.days}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (leave) => <StatusBadge status={String(leave.status)} />,
      },
      {
        key: 'decidedBy',
        header: 'Decided by',
        render: (leave) => leave.decidedByName ?? leave.decidedBy ?? '—',
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          {leavesQuery.data?.totalElements ?? 0} leave requests.
        </p>
        <ProtectedAction permission="HR_WRITE">
          <button
            type="button"
            className="btn-primary"
            disabled={branchId === null}
            onClick={() => setRequestOpen(true)}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Request leave
          </button>
        </ProtectedAction>
      </div>

      <FilterPanel
        onReset={() => {
          setStatus('');
          setEmployeeId('');
          setPage(0);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="leave-status" className="form-label">
              Status
            </label>
            <select
              id="leave-status"
              className="select-field"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">All statuses</option>
              {LEAVE_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="leave-employee" className="form-label">
              Employee
            </label>
            <select
              id="leave-employee"
              className="select-field"
              value={employeeId}
              onChange={(event) => setEmployeeId(event.target.value)}
            >
              {employeeOptions.map((option) => (
                <option key={option.value || 'all'} value={option.value}>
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
        rowKey={(leave) => leave.id}
        loading={leavesQuery.isPending}
        error={leavesQuery.isError ? getErrorMessage(leavesQuery.error) : null}
        onRetry={() => void leavesQuery.refetch()}
        emptyMessage="No leave requests match these filters"
        emptyDescription="Try another status or employee."
        actions={(leave) => {
          if (leave.status !== 'PENDING') {
            return <span className="text-xs text-slate-400">—</span>;
          }
          return (
            <div className="flex items-center justify-end gap-1">
              {canApprove ? (
                <>
                  <button
                    type="button"
                    className="btn-ghost btn-sm text-emerald-700 hover:bg-emerald-50"
                    aria-label={`Approve leave for ${leave.employeeName}`}
                    title="Approve"
                    onClick={() => setDecision({ leave, mode: 'approve' })}
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm text-red-600 hover:bg-red-50"
                    aria-label={`Reject leave for ${leave.employeeName}`}
                    title="Reject"
                    onClick={() => setDecision({ leave, mode: 'reject' })}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </>
              ) : null}
              {canWrite ? (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  aria-label={`Cancel leave for ${leave.employeeName}`}
                  title="Cancel request"
                  onClick={() => setCancelTarget(leave)}
                >
                  <CircleSlash className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          );
        }}
      />

      {(leavesQuery.data?.totalElements ?? 0) > 0 ? (
        <Pagination
          page={page}
          size={size}
          totalElements={leavesQuery.data?.totalElements ?? 0}
          totalPages={leavesQuery.data?.totalPages ?? 1}
          onPageChange={setPage}
          onSizeChange={(nextSize) => {
            setSize(nextSize);
            setPage(0);
          }}
        />
      ) : null}

      {requestOpen && branchId !== null ? (
        <LeaveRequestModal branchId={branchId} onClose={() => setRequestOpen(false)} />
      ) : null}

      {decision ? (
        <LeaveDecisionModal
          leave={decision.leave}
          decision={decision.mode}
          onClose={() => setDecision(null)}
        />
      ) : null}

      <ConfirmationDialog
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => {
          if (cancelTarget) cancelMutation.mutate(cancelTarget);
        }}
        title="Cancel leave request"
        message={
          cancelTarget
            ? `Cancel the pending leave for ${cancelTarget.employeeName}? The employee will need to submit a new request.`
            : ''
        }
        confirmLabel="Cancel request"
        destructive
        loading={cancelMutation.isPending}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export function HrPage() {
  const { currentBranchId, hasPermission } = useAuth();
  const [tab, setTab] = useState<Tab>('employees');

  const summaryQuery = useQuery({
    queryKey: ['hr', 'summary', currentBranchId],
    queryFn: () => getHrSummary(currentBranchId ?? undefined),
    staleTime: 60_000,
  });

  const summary = summaryQuery.data;
  const headcount = summary?.headcount ?? summary?.totalEmployees;
  const activeCount = summary?.headcountByStatus?.ACTIVE ?? summary?.activeEmployees;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Human resources"
        description="Employee records, leave decisions and attendance for the current branch."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <DashboardCard
          title="Headcount"
          value={headcount ?? '—'}
          icon={Users}
          tone="info"
          loading={summaryQuery.isPending}
        />
        <DashboardCard
          title="Active"
          value={activeCount ?? '—'}
          icon={UserRound}
          tone="success"
          loading={summaryQuery.isPending}
        />
        <DashboardCard
          title="Present today"
          value={summary?.presentToday ?? '—'}
          icon={CalendarCheck}
          tone="default"
          loading={summaryQuery.isPending}
        />
        <DashboardCard
          title="Pending leave"
          value={summary?.pendingLeaves ?? '—'}
          icon={CalendarDays}
          tone="warning"
          loading={summaryQuery.isPending}
        />
      </div>

      <div role="tablist" aria-label="HR sections" className="flex gap-1 border-b border-slate-200">
        {(
          [
            { id: 'employees', label: 'Employees' },
            { id: 'leave', label: 'Leave' },
          ] as Array<{ id: Tab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={
              tab === item.id
                ? 'border-b-2 border-blue-600 px-3 py-2 text-sm font-medium text-blue-700'
                : 'border-b-2 border-transparent px-3 py-2 text-sm font-medium text-slate-500 hover:text-slate-700'
            }
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'employees' ? (
        <EmployeesTab
          branchId={currentBranchId}
          canWrite={hasPermission('HR_WRITE')}
          canReadSalary={hasPermission('SALARY_READ')}
        />
      ) : (
        <LeaveTab
          branchId={currentBranchId}
          canWrite={hasPermission('HR_WRITE')}
          canApprove={hasPermission('HR_APPROVE')}
        />
      )}
    </div>
  );
}

export default HrPage;
