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
  ClipboardList,
  Plus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { formatClockTime, formatDate, toDateInputValue } from '@/utils/format';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';
import {
  BranchSelector,
  ConfirmationDialog,
  DashboardCard,
  DataTable,
  DatePicker,
  FilterPanel,
  FormInput,
  FormSelect,
  FormTextarea,
  Modal,
  PageHeader,
  Pagination,
  ProtectedAction,
  StatusBadge,
  type DataTableColumn,
} from '../../components';
import {
  cancelLeave,
  createLeave,
  decideLeave,
  getHrSummary,
  listAttendance,
  listEmployees,
  listLeaves,
  recordAttendance,
  recordBulkAttendance,
} from './api';
import {
  ATTENDANCE_STATUS_OPTIONS,
  LEAVE_STATUS_OPTIONS,
  LEAVE_TYPE_OPTIONS,
  attendanceDate,
  isActiveEmployee,
  leaveDayCount,
  type Attendance,
  type Employee,
  type Leave,
} from './types';

/**
 * Attendance register + leave lifecycle. Contracts mirror `HrDtos`:
 * - one attendance row per employee per day (single record conflicts on a
 *   duplicate; bulk skips duplicates and reports `{ created, skipped }`);
 * - leave approve/reject are `HR_APPROVE`, create/cancel are `HR_WRITE`;
 * - cancel is allowed server-side from PENDING or APPROVED only.
 */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

const ATTENDANCE_STATUSES: ['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'LEAVE', 'HOLIDAY'] = [
  'PRESENT',
  'ABSENT',
  'LATE',
  'HALF_DAY',
  'LEAVE',
  'HOLIDAY',
];
const LEAVE_TYPES: ['ANNUAL', 'SICK', 'UNPAID', 'MATERNITY', 'OTHER'] = [
  'ANNUAL',
  'SICK',
  'UNPAID',
  'MATERNITY',
  'OTHER',
];

/** Backend caps list size at 100, so walk every page for option lists. */
async function fetchAllBranchEmployees(branchId: number | null): Promise<Employee[]> {
  const collected: Employee[] = [];
  let page = 0;
  for (;;) {
    const result = await listEmployees({ branchId: branchId ?? undefined, page, size: 100 });
    collected.push(...result.content);
    if (result.content.length === 0 || page >= result.totalPages - 1) break;
    page += 1;
  }
  return collected;
}

function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
): void {
  for (const [path, message] of Object.entries(extractFieldErrors(error))) {
    setError(path as FieldPath<T>, { type: 'server', message });
  }
}

function useBranchEmployees(branchId: number | null) {
  return useQuery({
    queryKey: ['hr', 'employee-options-all', branchId],
    queryFn: () => fetchAllBranchEmployees(branchId),
    staleTime: 60_000,
  });
}

function employeeOptionLabel(employee: Employee): string {
  return `${employee.fullName} · ${employee.employeeNumber}`;
}

/* ------------------------------------------------------------------ */
/* Single attendance                                                   */
/* ------------------------------------------------------------------ */

const singleAttendanceSchema = z
  .object({
    employeeId: z.string().min(1, 'Select an employee'),
    date: z.string().regex(DATE_PATTERN, 'Date is required'),
    status: z.enum(ATTENDANCE_STATUSES),
    checkIn: z
      .string()
      .refine((value) => value === '' || TIME_PATTERN.test(value), 'Use HH:mm'),
    checkOut: z
      .string()
      .refine((value) => value === '' || TIME_PATTERN.test(value), 'Use HH:mm'),
    notes: z.string().trim().max(500, 'Keep the notes under 500 characters'),
  })
  .superRefine((value, ctx) => {
    if (value.checkIn && value.checkOut && value.checkOut < value.checkIn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['checkOut'],
        message: 'Check-out must be at or after check-in',
      });
    }
  });

type SingleAttendanceFormValues = z.infer<typeof singleAttendanceSchema>;

function SingleAttendanceModal({
  employees,
  initialDate,
  onClose,
}: {
  employees: Employee[];
  initialDate: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const form = useForm<SingleAttendanceFormValues>({
    resolver: zodResolver(singleAttendanceSchema),
    defaultValues: {
      employeeId: '',
      date: initialDate,
      status: 'PRESENT',
      checkIn: '',
      checkOut: '',
      notes: '',
    },
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = form;

  const mutation = useMutation({
    mutationFn: (values: SingleAttendanceFormValues) =>
      recordAttendance({
        employeeId: Number(values.employeeId),
        date: values.date,
        status: values.status,
        checkIn: values.checkIn || undefined,
        checkOut: values.checkOut || undefined,
        notes: values.notes.trim() || undefined,
      }),
    onSuccess: (saved) => {
      toast.success(`Attendance recorded for ${saved.employeeName ?? 'the employee'}.`);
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
      title="Record attendance"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button
            type="submit"
            form="single-attendance-form"
            className="btn-primary"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? 'Recording…' : 'Record attendance'}
          </button>
        </>
      }
    >
      <form
        id="single-attendance-form"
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
              options={[
                {
                  value: '',
                  label: employees.length === 0 ? 'No active employees on this branch' : 'Select an employee',
                },
                ...employees.map((employee) => ({
                  value: String(employee.id),
                  label: employeeOptionLabel(employee),
                })),
              ]}
              value={field.value}
              name={field.name}
              onBlur={field.onBlur}
              onChange={(event) => field.onChange(event.target.value)}
              error={errors.employeeId?.message}
            />
          )}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <DatePicker label="Date" required error={errors.date?.message} {...register('date')} />
          <Controller
            control={control}
            name="status"
            render={({ field }) => (
              <FormSelect
                label="Status"
                required
                options={ATTENDANCE_STATUS_OPTIONS}
                value={field.value}
                name={field.name}
                onBlur={field.onBlur}
                onChange={(event) => field.onChange(event.target.value)}
                error={errors.status?.message}
              />
            )}
          />
          <FormInput
            label="Check-in"
            type="time"
            error={errors.checkIn?.message}
            {...register('checkIn')}
          />
          <FormInput
            label="Check-out"
            type="time"
            error={errors.checkOut?.message}
            {...register('checkOut')}
          />
        </div>
        <FormTextarea label="Notes" rows={2} error={errors.notes?.message} {...register('notes')} />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Bulk attendance                                                     */
/* ------------------------------------------------------------------ */

interface BulkSelection {
  include: boolean;
  status: string;
}

function BulkAttendanceModal({
  employees,
  initialDate,
  onClose,
}: {
  employees: Employee[];
  initialDate: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [date, setDate] = useState(initialDate);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [selections, setSelections] = useState<Record<number, BulkSelection>>(() =>
    employees.reduce<Record<number, BulkSelection>>(
      (acc, employee) => {
        acc[employee.id] = { include: true, status: 'PRESENT' };
        return acc;
      },
      {},
    ),
  );

  const selectionFor = (employeeId: number): BulkSelection =>
    selections[employeeId] ?? { include: false, status: 'PRESENT' };

  const checkedCount = employees.filter((employee) => selectionFor(employee.id).include).length;

  const mutation = useMutation({
    mutationFn: async () => {
      const records = employees
        .filter((employee) => selectionFor(employee.id).include)
        .map((employee) => ({
          employeeId: employee.id,
          status: selectionFor(employee.id).status,
          notes: notes.trim() || undefined,
        }));
      // The bulk endpoint accepts at most 100 records per submission.
      let created = 0;
      let skipped = 0;
      for (let index = 0; index < records.length; index += 100) {
        const result = await recordBulkAttendance(date, records.slice(index, index + 100));
        created += result.created;
        skipped += result.skipped;
      }
      return { created, skipped };
    },
    onSuccess: (result) => {
      toast.success(
        `${result.created} attendance record${result.created === 1 ? '' : 's'} created.` +
          (result.skipped > 0
            ? ` ${result.skipped} skipped — already recorded for that date.`
            : ''),
      );
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      onClose();
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });

  const submit = () => {
    if (!DATE_PATTERN.test(date)) {
      setFormError('Choose a valid date.');
      return;
    }
    if (checkedCount === 0) {
      setFormError('Select at least one employee.');
      return;
    }
    setFormError('');
    mutation.mutate();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Bulk attendance marking"
      description="Employees already recorded for the date are skipped by the server and reported back."
      size="xl"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={submit}
            disabled={mutation.isPending || employees.length === 0}
          >
            {mutation.isPending
              ? 'Recording…'
              : `Record ${checkedCount} employee${checkedCount === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <DatePicker
            label="Date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <FormInput
            label="Notes (shared)"
            placeholder="Optional note for every selected record"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>

        {formError ? (
          <p role="alert" className="text-sm text-red-600">
            {formError}
          </p>
        ) : null}

        {employees.length === 0 ? (
          <p className="text-sm text-slate-500">No active employees on this branch to mark.</p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <div className="grid grid-cols-[2rem_1fr_12rem] items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span aria-hidden="true" />
              <span>Employee</span>
              <span>Status</span>
            </div>
            <ul className="max-h-80 divide-y divide-slate-200 overflow-y-auto">
              {employees.map((employee) => {
                const selection = selectionFor(employee.id);
                return (
                  <li
                    key={employee.id}
                    className="grid grid-cols-[2rem_1fr_12rem] items-center gap-3 px-3 py-2"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-blue-600"
                      checked={selection.include}
                      aria-label={`Include ${employee.fullName}`}
                      onChange={(event) =>
                        setSelections((current) => ({
                          ...current,
                          [employee.id]: { ...selection, include: event.target.checked },
                        }))
                      }
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm text-slate-900">{employee.fullName}</p>
                      <p className="truncate text-xs text-slate-500">
                        {employee.employeeNumber}
                        {employee.departmentName ? ` · ${employee.departmentName}` : ''}
                      </p>
                    </div>
                    <select
                      className="select-field"
                      aria-label={`Attendance status for ${employee.fullName}`}
                      value={selection.status}
                      disabled={!selection.include}
                      onChange={(event) =>
                        setSelections((current) => ({
                          ...current,
                          [employee.id]: { ...selection, status: event.target.value },
                        }))
                      }
                    >
                      {ATTENDANCE_STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Attendance section                                                  */
/* ------------------------------------------------------------------ */

function AttendanceSection({ branchId }: { branchId: number | null }) {
  const [date, setDate] = useState(() => toDateInputValue(new Date()));
  const [employeeId, setEmployeeId] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [singleOpen, setSingleOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  useEffect(() => {
    setPage(0);
  }, [date, employeeId, size, branchId]);

  const employeesQuery = useBranchEmployees(branchId);
  const allEmployees = employeesQuery.data ?? [];
  const activeEmployees = allEmployees.filter(isActiveEmployee);

  const query = useMemo(
    () => ({
      branchId: branchId ?? undefined,
      date: date || undefined,
      employeeId: employeeId ? Number(employeeId) : undefined,
      page,
      size,
    }),
    [branchId, date, employeeId, page, size],
  );

  const attendanceQuery = useQuery({
    queryKey: ['hr', 'attendance', query],
    queryFn: () => listAttendance(query),
    placeholderData: keepPreviousData,
  });

  const rows = attendanceQuery.data?.content ?? [];

  const columns = useMemo<DataTableColumn<Attendance>[]>(
    () => [
      {
        key: 'employeeName',
        header: 'Employee',
        render: (record) => (
          <div>
            <p className="text-slate-900">{record.employeeName ?? `Employee #${record.employeeId}`}</p>
            {record.employeeNumber ? (
              <p className="text-xs text-slate-500">{record.employeeNumber}</p>
            ) : null}
          </div>
        ),
      },
      {
        key: 'date',
        header: 'Date',
        render: (record) => formatDate(attendanceDate(record)),
      },
      {
        key: 'checkIn',
        header: 'Check-in',
        render: (record) => (
          <span className="tabular-nums">{formatClockTime(record.checkIn)}</span>
        ),
      },
      {
        key: 'checkOut',
        header: 'Check-out',
        render: (record) => (
          <span className="tabular-nums">{formatClockTime(record.checkOut)}</span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (record) => <StatusBadge status={String(record.status)} />,
      },
      {
        key: 'notes',
        header: 'Notes',
        render: (record) =>
          record.notes ? (
            <span className="block max-w-xs truncate" title={record.notes}>
              {record.notes}
            </span>
          ) : (
            '—'
          ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          {attendanceQuery.data?.totalElements ?? 0} attendance records
          {date ? ` for ${formatDate(date)}` : ''}.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <ProtectedAction permission="HR_WRITE">
            <button
              type="button"
              className="btn-secondary"
              disabled={employeesQuery.isPending || activeEmployees.length === 0}
              onClick={() => setBulkOpen(true)}
            >
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              Bulk marking
            </button>
          </ProtectedAction>
          <ProtectedAction permission="HR_WRITE">
            <button
              type="button"
              className="btn-primary"
              disabled={employeesQuery.isPending}
              onClick={() => setSingleOpen(true)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Record attendance
            </button>
          </ProtectedAction>
        </div>
      </div>

      <FilterPanel
        onReset={() => {
          setDate(toDateInputValue(new Date()));
          setEmployeeId('');
          setPage(0);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <DatePicker
            label="Date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <div>
            <label htmlFor="attendance-employee" className="form-label">
              Employee
            </label>
            <select
              id="attendance-employee"
              className="select-field"
              value={employeeId}
              onChange={(event) => setEmployeeId(event.target.value)}
              disabled={employeesQuery.isPending}
            >
              <option value="">{employeesQuery.isPending ? 'Loading employees…' : 'All employees'}</option>
              {allEmployees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employeeOptionLabel(employee)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </FilterPanel>

      <DataTable
        columns={columns}
        data={rows}
        rowKey={(record) => record.id}
        loading={attendanceQuery.isPending}
        error={attendanceQuery.isError ? extractErrorMessage(attendanceQuery.error) : null}
        onRetry={() => void attendanceQuery.refetch()}
        emptyMessage="No attendance records match these filters"
        emptyDescription="Record attendance for the date, or try another employee."
      />

      {(attendanceQuery.data?.totalElements ?? 0) > 0 ? (
        <Pagination
          page={page}
          size={size}
          totalElements={attendanceQuery.data?.totalElements ?? 0}
          totalPages={attendanceQuery.data?.totalPages ?? 1}
          onPageChange={setPage}
          onSizeChange={(nextSize) => {
            setSize(nextSize);
            setPage(0);
          }}
        />
      ) : null}

      {singleOpen ? (
        <SingleAttendanceModal
          employees={activeEmployees}
          initialDate={date || toDateInputValue(new Date())}
          onClose={() => setSingleOpen(false)}
        />
      ) : null}

      {bulkOpen ? (
        <BulkAttendanceModal
          employees={activeEmployees}
          initialDate={date || toDateInputValue(new Date())}
          onClose={() => setBulkOpen(false)}
        />
      ) : null}

    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Leave request creation                                              */
/* ------------------------------------------------------------------ */

/**
 * Local schema shaped to `CreateLeaveRequest`.
 * (`src/validations/leave.ts` coerces `employeeId` to a number and requires
 * a 5-character reason; the DTO carries a numeric id and a nullable reason.)
 */
const leaveSchema = z
  .object({
    employeeId: z.string().min(1, 'Select an employee'),
    leaveType: z.enum(LEAVE_TYPES),
    startDate: z.string().regex(DATE_PATTERN, 'Start date is required'),
    endDate: z.string().regex(DATE_PATTERN, 'End date is required'),
    reason: z
      .string()
      .trim()
      .min(3, 'Give a reason')
      .max(500, 'Keep the reason under 500 characters'),
  })
  .superRefine((value, ctx) => {
    if (
      DATE_PATTERN.test(value.startDate) &&
      DATE_PATTERN.test(value.endDate) &&
      value.endDate < value.startDate
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'End date cannot be before the start date',
      });
    }
  });

type LeaveFormValues = z.infer<typeof leaveSchema>;

function LeaveRequestModal({
  employees,
  onClose,
}: {
  employees: Employee[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();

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

  const requestedDays = leaveDayCount(watch('startDate'), watch('endDate'));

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
      toast.error(extractErrorMessage(error));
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
          <button type="submit" form="attendance-leave-form" className="btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Submitting…' : 'Submit request'}
          </button>
        </>
      }
    >
      <form
        id="attendance-leave-form"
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
              options={[
                {
                  value: '',
                  label:
                    employees.length === 0 ? 'No active employees on this branch' : 'Select an employee',
                },
                ...employees.map((employee) => ({
                  value: String(employee.id),
                  label: employeeOptionLabel(employee),
                })),
              ]}
              value={field.value}
              name={field.name}
              onBlur={field.onBlur}
              onChange={(event) => field.onChange(event.target.value)}
              error={errors.employeeId?.message}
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
          {requestedDays > 0
            ? `${requestedDays} calendar day${requestedDays === 1 ? '' : 's'} requested.`
            : 'Choose both dates to see the duration.'}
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
  const [noteError, setNoteError] = useState('');

  const mutation = useMutation({
    mutationFn: () => decideLeave(leave.id, decision, note),
    onSuccess: (saved) => {
      toast.success(
        `${saved.employeeName}'s ${String(saved.leaveType).toLowerCase()} leave was ${decision}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      onClose();
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });

  const submit = () => {
    if (note.trim().length > 500) {
      setNoteError('Keep the decision note under 500 characters.');
      return;
    }
    setNoteError('');
    mutation.mutate();
  };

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
            onClick={submit}
          >
            {mutation.isPending ? 'Saving…' : decision === 'approve' ? 'Approve leave' : 'Reject leave'}
          </button>
        </>
      }
    >
      <FormTextarea
        label="Decision note"
        rows={3}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        error={noteError || undefined}
        hint="Shared with the employee on the leave record."
      />
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Leave section                                                       */
/* ------------------------------------------------------------------ */

function LeaveSection({
  branchId,
  canWrite,
  canApprove,
}: {
  branchId: number | null;
  canWrite: boolean;
  canApprove: boolean;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [requestOpen, setRequestOpen] = useState(false);
  const [decision, setDecision] = useState<{ leave: Leave; mode: 'approve' | 'reject' } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Leave | null>(null);

  useEffect(() => {
    setPage(0);
  }, [status, employeeId, size, branchId]);

  const employeesQuery = useBranchEmployees(branchId);
  const allEmployees = employeesQuery.data ?? [];
  const activeEmployees = allEmployees.filter(isActiveEmployee);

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
    queryKey: ['hr', 'attendance-leaves', query],
    queryFn: () => listLeaves(query),
    placeholderData: keepPreviousData,
  });

  const cancelMutation = useMutation({
    mutationFn: (leave: Leave) => cancelLeave(leave.id),
    onSuccess: (leave) => {
      toast.success(`Leave request for ${leave.employeeName} cancelled.`);
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
      setCancelTarget(null);
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });

  const rows = leavesQuery.data?.content ?? [];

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
        key: 'reason',
        header: 'Reason',
        render: (leave) =>
          leave.reason ? (
            <span className="block max-w-xs truncate" title={leave.reason}>
              {leave.reason}
            </span>
          ) : (
            '—'
          ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (leave) => <StatusBadge status={String(leave.status)} />,
      },
      {
        key: 'decidedBy',
        header: 'Decided by',
        render: (leave) =>
          leave.decidedByName ??
          (leave.decidedBy !== null && leave.decidedBy !== undefined ? String(leave.decidedBy) : '—'),
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">{leavesQuery.data?.totalElements ?? 0} leave requests.</p>
        <ProtectedAction permission="HR_WRITE">
          <button type="button" className="btn-primary" onClick={() => setRequestOpen(true)}>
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
            <label htmlFor="attendance-leave-status" className="form-label">
              Status
            </label>
            <select
              id="attendance-leave-status"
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
            <label htmlFor="attendance-leave-employee" className="form-label">
              Employee
            </label>
            <select
              id="attendance-leave-employee"
              className="select-field"
              value={employeeId}
              onChange={(event) => setEmployeeId(event.target.value)}
              disabled={employeesQuery.isPending}
            >
              <option value="">All employees</option>
              {allEmployees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employeeOptionLabel(employee)}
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
        error={leavesQuery.isError ? extractErrorMessage(leavesQuery.error) : null}
        onRetry={() => void leavesQuery.refetch()}
        emptyMessage="No leave requests match these filters"
        emptyDescription="Try another status or employee."
        actions={(leave) => {
          // Approve/reject: PENDING only, HR_APPROVE holders.
          // Cancel: server allows PENDING or APPROVED, HR_WRITE holders.
          const cancellable = leave.status === 'PENDING' || leave.status === 'APPROVED';
          if (leave.status !== 'PENDING' && !(cancellable && canWrite)) {
            return <span className="text-xs text-slate-400">—</span>;
          }
          return (
            <div className="flex items-center justify-end gap-1">
              {leave.status === 'PENDING' && canApprove ? (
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
              {cancellable && canWrite ? (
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

      {requestOpen ? (
        <LeaveRequestModal employees={activeEmployees} onClose={() => setRequestOpen(false)} />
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
            ? `Cancel the ${String(cancelTarget.status).toLowerCase()} leave for ${cancelTarget.employeeName}? The employee will need to submit a new request.`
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

type Tab = 'attendance' | 'leave';

export default function AttendancePage() {
  const { currentBranchId, hasPermission } = useAuth();
  const [tab, setTab] = useState<Tab>('attendance');

  const summaryQuery = useQuery({
    queryKey: ['hr', 'summary', currentBranchId],
    queryFn: () => getHrSummary(currentBranchId ?? undefined),
    staleTime: 60_000,
  });
  const summary = summaryQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Attendance & leave"
        description="Daily attendance marking and leave decisions for the current branch."
        actions={<BranchSelector />}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <DashboardCard
          title="Headcount"
          value={summary?.headcount ?? summary?.totalEmployees ?? '—'}
          icon={Users}
          tone="info"
          loading={summaryQuery.isPending}
        />
        <DashboardCard
          title="Present today"
          value={summary?.presentToday ?? '—'}
          icon={CalendarCheck}
          tone="success"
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

      <div role="tablist" aria-label="Attendance sections" className="flex gap-1 border-b border-slate-200">
        {(
          [
            { id: 'attendance', label: 'Attendance' },
            { id: 'leave', label: 'Leave requests' },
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

      {tab === 'attendance' ? (
        <AttendanceSection branchId={currentBranchId} />
      ) : (
        <LeaveSection
          branchId={currentBranchId}
          canWrite={hasPermission('HR_WRITE')}
          canApprove={hasPermission('HR_APPROVE')}
        />
      )}
    </div>
  );
}
