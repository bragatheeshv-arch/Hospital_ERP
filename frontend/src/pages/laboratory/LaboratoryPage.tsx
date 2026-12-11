import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Ban,
  Check,
  ClipboardList,
  Droplet,
  Eye,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { API_V1, post } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDebounce } from '../../hooks/useDebounce';
import { branchesApi } from '../../services/branches';
import { doctorsApi } from '../../services/doctors';
import { laboratoryApi } from '../../services/laboratory';
import { lookupPatients } from '../../services/patients';
import { usersApi } from '../../services/users';
import BranchSelector from '../../components/BranchSelector';
import ConfirmButton from '../../components/ConfirmButton';
import ConfirmationDialog from '../../components/ConfirmationDialog';
import DataTable, { type DataTableColumn } from '../../components/DataTable';
import EmptyState from '../../components/EmptyState';
import FilterPanel from '../../components/FilterPanel';
import FormInput from '../../components/FormInput';
import FormSelect from '../../components/FormSelect';
import FormTextarea from '../../components/FormTextarea';
import Modal from '../../components/Modal';
import PageHeader from '../../components/PageHeader';
import Pagination from '../../components/Pagination';
import ProtectedAction from '../../components/ProtectedAction';
import SearchBar from '../../components/SearchBar';
import StatusBadge from '../../components/StatusBadge';
import ResultEntryModal, {
  type LabResultLineInput,
  type ResultEntryItem,
} from './ResultEntryModal';
import { extractErrorMessage, extractFieldErrors } from '../../utils/errors';
import { cn } from '../../utils/cn';
import { formatCurrency, formatDateTime } from '../../utils/format';
import type { PageResponse } from '../../types/api';
import type {
  CreateLabRequest,
  DoctorListParams,
  LabRequestListParams,
  LabResultUpdate,
  LabTestListParams,
  LabTestRequest,
  PatientLookupDto,
} from '../../types/domain';

/**
 * Row shapes mirror the backend laboratory records (`LabDtos`): catalog rows
 * carry `branchId`/`unit`/`referenceRange`, request summaries carry ids, and
 * detail items use `resultUnit`. The frontend domain types lag those names,
 * so service calls are cast at the boundary and read through accessors here.
 *
 * The one service wrapper that cannot be reused is technician assignment:
 * `laboratoryApi.assignTechnician` posts to `/assign-technician`, while
 * `LabRequestController` maps `POST /lab/requests/{id}/assign` with a
 * `{ technicianId }` body, so that call goes through the shared client.
 */
interface LabTestRow {
  id: number;
  branchId?: number | null;
  code: string;
  name: string;
  category?: string | null;
  unit?: string | null;
  referenceRange?: string | null;
  price: number;
  active: boolean;
  turnaroundHours?: number | null;
}

interface LabItemRow {
  id: number;
  labTestId?: number | null;
  testId?: number | null;
  testCode: string;
  testName: string;
  status?: string | null;
  resultValue?: string | null;
  resultUnit?: string | null;
  unit?: string | null;
  referenceRange?: string | null;
  flag?: string | null;
}

interface LabRequestRow {
  id: number;
  requestNumber: string;
  branchId: number;
  patientId: number;
  patientName?: string | null;
  doctorId?: number | null;
  doctorName?: string | null;
  assignedTechnicianId?: number | null;
  technicianName?: string | null;
  status: string;
  requestedAt: string;
  sampleCollectedAt?: string | null;
  completedAt?: string | null;
  verifiedAt?: string | null;
  releasedAt?: string | null;
  notes?: string | null;
  items?: LabItemRow[];
}

interface DoctorOptionRow {
  id: number;
  fullName: string;
  specialization?: string | null;
  specialty?: string | null;
}

type LabTab = 'tests' | 'requests';
type LabAction = 'collect' | 'complete' | 'verify' | 'release';

interface PendingAction {
  request: LabRequestRow;
  action: LabAction;
}

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'REQUESTED', label: 'Requested' },
  { value: 'SAMPLE_COLLECTED', label: 'Sample collected' },
  { value: 'PROCESSING', label: 'Processing' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'RELEASED', label: 'Released' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const ACTION_META: Record<
  LabAction,
  { title: string; verb: string; confirmLabel: string; success: string }
> = {
  collect: {
    title: 'Collect sample',
    verb: 'Mark the sample as collected for',
    confirmLabel: 'Collect sample',
    success: 'Sample collected.',
  },
  complete: {
    title: 'Complete request',
    verb: 'Complete',
    confirmLabel: 'Complete request',
    success: 'Lab request completed.',
  },
  verify: {
    title: 'Verify results',
    verb: 'Verify the completed results for',
    confirmLabel: 'Verify results',
    success: 'Results verified.',
  },
  release: {
    title: 'Release results',
    verb: 'Release the verified results for',
    confirmLabel: 'Release results',
    success: 'Results released.',
  },
};

const SMALL_BUTTON =
  'inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-60';
const CANCEL_BUTTON =
  'inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 disabled:cursor-not-allowed disabled:opacity-60';

const labTestFormSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Code is required')
    .max(40, 'Code must be 40 characters or fewer'),
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .max(200, 'Name must be 200 characters or fewer'),
  category: z
    .string()
    .trim()
    .min(1, 'Category is required')
    .max(80, 'Category must be 80 characters or fewer'),
  unit: z.string().trim().max(40, 'Unit must be 40 characters or fewer').optional().or(z.literal('')),
  referenceRange: z
    .string()
    .trim()
    .max(120, 'Reference range must be 120 characters or fewer')
    .optional()
    .or(z.literal('')),
  price: z
    .string()
    .trim()
    .min(1, 'Enter a price')
    .regex(/^\d+(\.\d{1,2})?$/, 'Enter a price with up to two decimals')
    .refine((value) => Number(value) <= 9_999_999_999.99, 'Price is too large'),
  branchId: z.string().trim().optional().or(z.literal('')),
  active: z.enum(['true', 'false'], {
    required_error: 'Select a status',
    invalid_type_error: 'Select a status',
  }),
});

type LabTestFormValues = z.infer<typeof labTestFormSchema>;

const EMPTY_TEST_FORM: LabTestFormValues = {
  code: '',
  name: '',
  category: '',
  unit: '',
  referenceRange: '',
  price: '',
  branchId: '',
  active: 'true',
};

const TEST_FORM_FIELDS = Object.keys(labTestFormSchema.shape) as Array<keyof LabTestFormValues>;

/** Backend status is `PROCESSING`; the frontend alias `IN_PROGRESS` is folded in. */
function normalizeStatus(status: string | null | undefined): string {
  const value = (status ?? '').trim().toUpperCase();
  return value === 'IN_PROGRESS' ? 'PROCESSING' : value;
}

function isTerminalStatus(status: string | null | undefined): boolean {
  const value = normalizeStatus(status);
  return value === 'RELEASED' || value === 'CANCELLED';
}

function blankToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function boolFilter(value: string): boolean | undefined {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}

function specialtyOf(doctor: DoctorOptionRow): string {
  return doctor.specialization?.trim() || doctor.specialty?.trim() || '';
}

export default function LaboratoryPage() {
  const { currentBranchId } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<LabTab>('requests');

  // Catalog filters / paging
  const [testSearch, setTestSearch] = useState('');
  const [testCategory, setTestCategory] = useState('');
  const [testActive, setTestActive] = useState('');
  const [testPage, setTestPage] = useState(0);
  const testSize = 20;

  // Request filters / paging
  const [requestStatus, setRequestStatus] = useState('');
  const [requestPage, setRequestPage] = useState(0);
  const requestSize = 20;

  // Catalog form
  const [testFormOpen, setTestFormOpen] = useState(false);
  const [editingTestId, setEditingTestId] = useState<number | null>(null);

  // Create-request form
  const [createOpen, setCreateOpen] = useState(false);
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<PatientLookupDto | null>(null);
  const [requestDoctorId, setRequestDoctorId] = useState('');
  const [selectedTestIds, setSelectedTestIds] = useState<number[]>([]);
  const [requestNotes, setRequestNotes] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  // Workflow modals / detail
  const [detailRequest, setDetailRequest] = useState<LabRequestRow | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [resultDetail, setResultDetail] = useState<LabRequestRow | null>(null);
  const [loadingResultId, setLoadingResultId] = useState<number | null>(null);
  const [assignRequest, setAssignRequest] = useState<LabRequestRow | null>(null);
  const [technicianId, setTechnicianId] = useState('');
  const [cancelRequest, setCancelRequest] = useState<LabRequestRow | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const debouncedTestSearch = useDebounce(testSearch, 350);
  const debouncedPatientSearch = useDebounce(patientSearch, 300);

  const testForm = useForm<LabTestFormValues>({
    resolver: zodResolver(labTestFormSchema),
    defaultValues: EMPTY_TEST_FORM,
  });
  const {
    register: registerTest,
    handleSubmit: handleTestSubmit,
    reset: resetTestForm,
    setError: setTestError,
    formState: { errors: testErrors },
  } = testForm;

  const branchesQuery = useQuery({
    queryKey: ['branches', 'accessible', 'laboratory'],
    queryFn: () => branchesApi.accessible(),
    staleTime: 5 * 60_000,
  });

  const testsQuery = useQuery({
    queryKey: [
      'lab-tests',
      'catalog',
      {
        branchId: currentBranchId,
        search: debouncedTestSearch,
        category: testCategory,
        active: testActive,
        page: testPage,
        size: testSize,
      },
    ],
    queryFn: async () => {
      const params = {
        branchId: currentBranchId ?? undefined,
        category: testCategory || undefined,
        active: boolFilter(testActive),
        search: debouncedTestSearch.trim() || undefined,
        page: testPage,
        size: testSize,
      } as unknown as LabTestListParams;
      const result = await laboratoryApi.listLabTests(params);
      return result as unknown as PageResponse<LabTestRow>;
    },
    enabled: currentBranchId !== null,
    placeholderData: (previous) => previous,
  });

  const categoriesQuery = useQuery({
    queryKey: ['lab-tests', 'categories', currentBranchId],
    queryFn: async () => {
      const params = {
        branchId: currentBranchId ?? undefined,
        page: 0,
        size: 100,
      } as unknown as LabTestListParams;
      const result = await laboratoryApi.listLabTests(params);
      return result as unknown as PageResponse<LabTestRow>;
    },
    enabled: currentBranchId !== null,
    staleTime: 60_000,
  });

  const requestsQuery = useQuery({
    queryKey: [
      'lab-requests',
      'list',
      { branchId: currentBranchId, status: requestStatus, page: requestPage, size: requestSize },
    ],
    queryFn: async () => {
      const params = {
        branchId: currentBranchId ?? undefined,
        status: requestStatus || undefined,
        page: requestPage,
        size: requestSize,
      } as unknown as LabRequestListParams;
      const result = await laboratoryApi.listLabRequests(params);
      return result as unknown as PageResponse<LabRequestRow>;
    },
    enabled: currentBranchId !== null,
    placeholderData: (previous) => previous,
  });

  const activeTestsQuery = useQuery({
    queryKey: ['lab-tests', 'active-for-request', currentBranchId],
    queryFn: async () => {
      const params = {
        branchId: currentBranchId ?? undefined,
        active: true,
        page: 0,
        size: 100,
      } as unknown as LabTestListParams;
      const result = await laboratoryApi.listLabTests(params);
      return result as unknown as PageResponse<LabTestRow>;
    },
    enabled: createOpen && currentBranchId !== null,
  });

  const requestDoctorsQuery = useQuery({
    queryKey: ['doctors', 'lab-request-options', currentBranchId],
    queryFn: async () => {
      const params = {
        branchId: currentBranchId ?? undefined,
        page: 0,
        size: 100,
      } as unknown as DoctorListParams;
      const result = await doctorsApi.listDoctors(params);
      return result as unknown as PageResponse<DoctorOptionRow>;
    },
    enabled: createOpen && currentBranchId !== null,
  });

  const patientLookupQuery = useQuery({
    queryKey: ['patients', 'lookup', debouncedPatientSearch],
    queryFn: () => lookupPatients({ query: debouncedPatientSearch.trim(), limit: 8 }),
    enabled: createOpen && debouncedPatientSearch.trim().length >= 2,
  });

  const techniciansQuery = useQuery({
    queryKey: [
      'users',
      'lab-technicians',
      assignRequest?.branchId ?? currentBranchId ?? 'all',
    ],
    queryFn: () =>
      usersApi.list({
        branchId: assignRequest?.branchId ?? currentBranchId ?? undefined,
        role: 'LAB_TECHNICIAN',
        page: 0,
        size: 100,
      }),
    enabled: assignRequest !== null,
  });

  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);
  const branchNameById = useMemo(() => {
    const map = new Map<number, string>();
    branches.forEach((branch) => map.set(branch.id, `${branch.name} · ${branch.code}`));
    return map;
  }, [branches]);

  const testCategoryOptions = useMemo(() => {
    const categories = new Set<string>();
    (categoriesQuery.data?.content ?? []).forEach((test) => {
      if (test.category?.trim()) categories.add(test.category.trim());
    });
    return [
      { value: '', label: 'All categories' },
      ...[...categories].sort().map((category) => ({ value: category, label: category })),
    ];
  }, [categoriesQuery.data]);

  const testBranchOptions = useMemo(
    () => [
      { value: '', label: 'Organization-wide (all branches)' },
      ...branches.map((branch) => ({
        value: String(branch.id),
        label: `${branch.name} · ${branch.code}`,
      })),
    ],
    [branches],
  );

  const requestDoctorOptions = useMemo(
    () =>
      (requestDoctorsQuery.data?.content ?? []).map((doctor) => {
        const specialty = specialtyOf(doctor);
        return {
          value: String(doctor.id),
          label: specialty ? `${doctor.fullName} · ${specialty}` : doctor.fullName,
        };
      }),
    [requestDoctorsQuery.data],
  );

  const activeTests = useMemo(
    () => activeTestsQuery.data?.content ?? [],
    [activeTestsQuery.data],
  );

  const selectedTestsTotal = useMemo(
    () =>
      activeTests
        .filter((test) => selectedTestIds.includes(test.id))
        .reduce((sum, test) => sum + Number(test.price ?? 0), 0),
    [activeTests, selectedTestIds],
  );

  const resultItems: ResultEntryItem[] = useMemo(
    () =>
      (resultDetail?.items ?? []).map((item) => ({
        itemId: item.id,
        testCode: item.testCode,
        testName: item.testName,
        status: item.status ?? null,
        resultValue: item.resultValue ?? null,
        resultUnit: item.resultUnit ?? item.unit ?? null,
        unit: item.unit ?? item.resultUnit ?? null,
        referenceRange: item.referenceRange ?? null,
        flag: item.flag ?? null,
      })),
    [resultDetail],
  );

  function invalidateLabQueries() {
    void queryClient.invalidateQueries({ queryKey: ['lab-requests'] });
    void queryClient.invalidateQueries({ queryKey: ['lab-tests'] });
  }

  async function loadRequestDetail(id: number): Promise<LabRequestRow> {
    const result = await laboratoryApi.getLabRequest(id);
    return result as unknown as LabRequestRow;
  }

  function refreshOpenDetail(id: number) {
    if (detailRequest?.id === id) {
      void loadRequestDetail(id)
        .then(setDetailRequest)
        .catch(() => undefined);
    }
  }

  async function openDetail(row: LabRequestRow) {
    setLoadingDetailId(row.id);
    try {
      setDetailRequest(await loadRequestDetail(row.id));
    } catch (error) {
      toastError(extractErrorMessage(error, 'Could not load the lab request.'));
    } finally {
      setLoadingDetailId(null);
    }
  }

  async function openResultEntry(row: LabRequestRow) {
    setLoadingResultId(row.id);
    try {
      setResultDetail(await loadRequestDetail(row.id));
    } catch (error) {
      toastError(extractErrorMessage(error, 'Could not load the lab request items.'));
    } finally {
      setLoadingResultId(null);
    }
  }

  const saveTestMutation = useMutation({
    mutationFn: (values: LabTestFormValues) => {
      const payload = {
        code: values.code.trim(),
        name: values.name.trim(),
        category: values.category.trim(),
        unit: blankToUndefined(values.unit),
        referenceRange: blankToUndefined(values.referenceRange),
        price: Number(values.price),
        branchId: values.branchId ? Number(values.branchId) : undefined,
        active: values.active === 'true',
      } as unknown as LabTestRequest;
      return editingTestId !== null
        ? laboratoryApi.updateLabTest(editingTestId, payload)
        : laboratoryApi.createLabTest(payload);
    },
    onSuccess: () => {
      const wasEditing = editingTestId !== null;
      invalidateLabQueries();
      toastSuccess(wasEditing ? 'Lab test updated.' : 'Lab test added.');
      closeTestForm(true);
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      TEST_FORM_FIELDS.forEach((field) => {
        const message = fieldErrors[field];
        if (message) setTestError(field, { type: 'server', message });
      });
      toastError(extractErrorMessage(error, 'Could not save the lab test.'));
    },
  });

  const testStatusMutation = useMutation({
    mutationFn: (test: LabTestRow) =>
      laboratoryApi.setLabTestStatus(test.id, { active: !test.active }),
    onSuccess: (_data, test) => {
      invalidateLabQueries();
      toastSuccess(test.active ? 'Lab test deactivated.' : 'Lab test activated.');
    },
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: LabAction }) => {
      switch (action) {
        case 'collect':
          return laboratoryApi.collectSample(id);
        case 'complete':
          return laboratoryApi.completeLabRequest(id);
        case 'verify':
          return laboratoryApi.verifyLabRequest(id);
        case 'release':
          return laboratoryApi.releaseLabRequest(id);
      }
    },
    onSuccess: (_data, variables) => {
      invalidateLabQueries();
      refreshOpenDetail(variables.id);
      toastSuccess(ACTION_META[variables.action].success);
      setPendingAction(null);
    },
    onError: (error) => {
      toastError(extractErrorMessage(error, 'Could not complete that step.'));
    },
  });

  const assignMutation = useMutation({
    mutationFn: ({ id, technicianUserId }: { id: number; technicianUserId: number }) =>
      post(`${API_V1}/lab/requests/${id}/assign`, { technicianId: technicianUserId }),
    onSuccess: (_data, variables) => {
      invalidateLabQueries();
      refreshOpenDetail(variables.id);
      toastSuccess('Technician assigned.');
      setAssignRequest(null);
      setTechnicianId('');
    },
    onError: (error) => {
      toastError(extractErrorMessage(error, 'Could not assign the technician.'));
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) =>
      laboratoryApi.cancelLabRequest(id, { reason }),
    onSuccess: (_data, variables) => {
      invalidateLabQueries();
      refreshOpenDetail(variables.id);
      toastSuccess('Lab request cancelled.');
      setCancelRequest(null);
      setCancelReason('');
      setCancelError(null);
    },
    onError: (error) => {
      setCancelError(extractErrorMessage(error, 'Could not cancel the lab request.'));
    },
  });

  const createRequestMutation = useMutation({
    mutationFn: (body: {
      patientId: number;
      doctorId: number;
      testIds: number[];
      notes?: string;
    }) => {
      if (currentBranchId === null) {
        throw new Error('Select a branch before creating a lab request.');
      }
      const payload = {
        branchId: currentBranchId,
        patientId: body.patientId,
        doctorId: body.doctorId,
        testIds: body.testIds,
        notes: body.notes,
      } as unknown as CreateLabRequest;
      return laboratoryApi.createLabRequest(payload);
    },
    onSuccess: () => {
      invalidateLabQueries();
      toastSuccess('Lab request created.');
      closeCreateRequest(true);
      setTab('requests');
      setRequestPage(0);
    },
    onError: (error) => {
      setCreateError(extractErrorMessage(error, 'Could not create the lab request.'));
    },
  });

  const resultsMutation = useMutation({
    mutationFn: (lines: LabResultLineInput[]) => {
      if (!resultDetail) throw new Error('No lab request selected.');
      const payload = {
        items: lines.map((line) => ({
          itemId: line.itemId,
          resultValue: line.resultValue,
          resultUnit: line.resultUnit,
          referenceRange: line.referenceRange,
          flag: line.flag ? String(line.flag) : undefined,
        })),
      } as unknown as LabResultUpdate;
      return laboratoryApi.enterResults(resultDetail.id, payload);
    },
    onSuccess: () => {
      invalidateLabQueries();
      if (resultDetail) refreshOpenDetail(resultDetail.id);
      toastSuccess('Results saved.');
    },
  });

  function resetTestFilters() {
    setTestSearch('');
    setTestCategory('');
    setTestActive('');
    setTestPage(0);
  }

  function openCreateTest() {
    setEditingTestId(null);
    resetTestForm({
      ...EMPTY_TEST_FORM,
      branchId: currentBranchId !== null ? String(currentBranchId) : '',
    });
    setTestFormOpen(true);
  }

  function openEditTest(test: LabTestRow) {
    setEditingTestId(test.id);
    resetTestForm({
      code: test.code,
      name: test.name,
      category: test.category ?? '',
      unit: test.unit ?? '',
      referenceRange: test.referenceRange ?? '',
      price: String(test.price),
      branchId: test.branchId ? String(test.branchId) : '',
      active: test.active ? 'true' : 'false',
    });
    setTestFormOpen(true);
  }

  function closeTestForm(force = false) {
    if (!force && saveTestMutation.isPending) return;
    setTestFormOpen(false);
    setEditingTestId(null);
    resetTestForm(EMPTY_TEST_FORM);
  }

  function openCreateRequest() {
    setCreateOpen(true);
    setCreateError(null);
  }

  function closeCreateRequest(force = false) {
    if (!force && createRequestMutation.isPending) return;
    setCreateOpen(false);
    setPatientSearch('');
    setSelectedPatient(null);
    setRequestDoctorId('');
    setSelectedTestIds([]);
    setRequestNotes('');
    setCreateError(null);
  }

  function toggleTestSelection(testId: number, checked: boolean) {
    setSelectedTestIds((current) =>
      checked ? [...current, testId] : current.filter((id) => id !== testId),
    );
  }

  function submitCreateRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createRequestMutation.isPending) return;
    if (!selectedPatient) {
      setCreateError('Select a patient for this request.');
      return;
    }
    if (!requestDoctorId) {
      setCreateError('Select the requesting doctor.');
      return;
    }
    if (selectedTestIds.length === 0) {
      setCreateError('Select at least one lab test.');
      return;
    }
    setCreateError(null);
    createRequestMutation.mutate({
      patientId: selectedPatient.id,
      doctorId: Number(requestDoctorId),
      testIds: selectedTestIds,
      notes: blankToUndefined(requestNotes),
    });
  }

  function submitAssign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assignRequest || !technicianId || assignMutation.isPending) return;
    assignMutation.mutate({
      id: assignRequest.id,
      technicianUserId: Number(technicianId),
    });
  }

  function submitCancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cancelRequest || cancelMutation.isPending) return;
    const reason = cancelReason.trim();
    if (!reason) {
      setCancelError('Enter a cancellation reason.');
      return;
    }
    if (reason.length > 500) {
      setCancelError('Cancellation reason must be 500 characters or fewer.');
      return;
    }
    setCancelError(null);
    cancelMutation.mutate({ id: cancelRequest.id, reason });
  }

  function renderRequestActions(row: LabRequestRow): ReactNode {
    const status = normalizeStatus(row.status);
    const terminal = isTerminalStatus(row.status);

    return (
      <div className="flex flex-wrap items-center justify-end gap-1">
        <button
          type="button"
          onClick={() => void openDetail(row)}
          disabled={loadingDetailId === row.id}
          className={cn(SMALL_BUTTON)}
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          {loadingDetailId === row.id ? 'Loading…' : 'View'}
        </button>

        {!terminal ? (
          <ProtectedAction permission="LAB_WRITE">
            <button
              type="button"
              onClick={() => {
                setAssignRequest(row);
                setTechnicianId(
                  row.assignedTechnicianId ? String(row.assignedTechnicianId) : '',
                );
              }}
              className={cn(SMALL_BUTTON)}
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Assign
            </button>
          </ProtectedAction>
        ) : null}

        {status === 'REQUESTED' ? (
          <ProtectedAction permission="LAB_WRITE">
            <button
              type="button"
              onClick={() => setPendingAction({ request: row, action: 'collect' })}
              className="btn-primary btn-sm"
            >
              <Droplet className="h-3.5 w-3.5" aria-hidden="true" />
              Collect sample
            </button>
          </ProtectedAction>
        ) : null}

        {status === 'SAMPLE_COLLECTED' || status === 'PROCESSING' ? (
          <ProtectedAction permission="LAB_WRITE">
            <button
              type="button"
              onClick={() => void openResultEntry(row)}
              disabled={loadingResultId === row.id}
              className="btn-primary btn-sm"
            >
              <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
              {loadingResultId === row.id ? 'Loading…' : 'Enter results'}
            </button>
          </ProtectedAction>
        ) : null}

        {status === 'PROCESSING' ? (
          <ProtectedAction permission="LAB_WRITE">
            <button
              type="button"
              onClick={() => setPendingAction({ request: row, action: 'complete' })}
              className="btn-primary btn-sm"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Complete
            </button>
          </ProtectedAction>
        ) : null}

        {status === 'COMPLETED' ? (
          <ProtectedAction permission="LAB_VERIFY">
            <button
              type="button"
              onClick={() => setPendingAction({ request: row, action: 'verify' })}
              className="btn-primary btn-sm"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Verify
            </button>
          </ProtectedAction>
        ) : null}

        {status === 'VERIFIED' ? (
          <ProtectedAction permission="LAB_RELEASE">
            <button
              type="button"
              onClick={() => setPendingAction({ request: row, action: 'release' })}
              className="btn-primary btn-sm"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Release
            </button>
          </ProtectedAction>
        ) : null}

        {!terminal ? (
          <ProtectedAction permission="LAB_WRITE">
            <button
              type="button"
              onClick={() => {
                setCancelRequest(row);
                setCancelReason('');
                setCancelError(null);
              }}
              className={CANCEL_BUTTON}
            >
              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
              Cancel
            </button>
          </ProtectedAction>
        ) : null}
      </div>
    );
  }

  const testColumns: DataTableColumn<LabTestRow>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (test) => (
        <span className="font-mono text-xs font-semibold text-slate-700">{test.code}</span>
      ),
    },
    {
      key: 'name',
      header: 'Test',
      render: (test) => (
        <div>
          <p className="font-medium text-slate-900">{test.name}</p>
          <p className="text-xs text-slate-500">{test.category || '—'}</p>
        </div>
      ),
    },
    {
      key: 'unit',
      header: 'Unit',
      render: (test) => <span className="text-slate-700">{test.unit?.trim() || '—'}</span>,
    },
    {
      key: 'referenceRange',
      header: 'Reference range',
      render: (test) => (
        <span className="text-slate-700">{test.referenceRange?.trim() || '—'}</span>
      ),
    },
    {
      key: 'price',
      header: 'Price',
      render: (test) => (
        <span className="font-medium text-slate-900">{formatCurrency(test.price)}</span>
      ),
    },
    {
      key: 'branchId',
      header: 'Branch',
      render: (test) => (
        <span className="text-slate-700">
          {test.branchId
            ? (branchNameById.get(test.branchId) ?? `Branch #${test.branchId}`)
            : 'All branches'}
        </span>
      ),
    },
    {
      key: 'active',
      header: 'Status',
      render: (test) => <StatusBadge status={test.active ? 'ACTIVE' : 'INACTIVE'} />,
    },
  ];

  const requestColumns: DataTableColumn<LabRequestRow>[] = [
    {
      key: 'requestNumber',
      header: 'Request',
      render: (request) => (
        <span className="font-mono text-xs font-semibold text-slate-700">
          {request.requestNumber}
        </span>
      ),
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (request) => (
        <span className="text-slate-700">
          {request.patientName?.trim() || `Patient #${request.patientId}`}
        </span>
      ),
    },
    {
      key: 'doctor',
      header: 'Doctor',
      render: (request) => (
        <span className="text-slate-700">
          {request.doctorName?.trim() ||
            (request.doctorId ? `Doctor #${request.doctorId}` : '—')}
        </span>
      ),
    },
    {
      key: 'assignedTechnicianId',
      header: 'Technician',
      render: (request) => (
        <span className="text-slate-700">
          {request.technicianName?.trim() ||
            (request.assignedTechnicianId
              ? `User #${request.assignedTechnicianId}`
              : 'Unassigned')}
        </span>
      ),
    },
    {
      key: 'requestedAt',
      header: 'Requested',
      render: (request) => (
        <span className="text-slate-600">{formatDateTime(request.requestedAt)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (request) => <StatusBadge status={normalizeStatus(request.status)} />,
    },
  ];

  if (currentBranchId === null) {
    return (
      <div className="space-y-6">
        <PageHeader title="Laboratory" description="Lab test catalog and request workflow for the selected branch." />
        <div className="card p-6">
          <BranchSelector />
        </div>
        <EmptyState
          title="No branch selected"
          description="Choose a branch to work with its lab tests and requests."
        />
      </div>
    );
  }

  const pendingMeta = pendingAction ? ACTION_META[pendingAction.action] : null;
  const testsTotal = testsQuery.data?.totalElements ?? 0;
  const requestsTotal = requestsQuery.data?.totalElements ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Laboratory"
        description="Maintain the test catalog and move requests from sample collection through verified release."
        actions={
          <div className="flex items-center gap-3">
            <BranchSelector />
            {tab === 'tests' ? (
              <ProtectedAction permission="LAB_WRITE">
                <button type="button" onClick={openCreateTest} className="btn-primary">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add lab test
                </button>
              </ProtectedAction>
            ) : (
              <ProtectedAction permission="LAB_WRITE">
                <button type="button" onClick={openCreateRequest} className="btn-primary">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New request
                </button>
              </ProtectedAction>
            )}
          </div>
        }
      />

      <div className="border-b border-slate-200" role="tablist" aria-label="Laboratory sections">
        {(
          [
            { id: 'tests', label: 'Lab Tests' },
            { id: 'requests', label: 'Requests' },
          ] as Array<{ id: LabTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={cn(
              '-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
              tab === item.id
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'tests' ? (
        <div className="space-y-4" role="tabpanel" aria-label="Lab Tests">
          <FilterPanel onReset={resetTestFilters}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <div className="xl:col-span-2">
                <SearchBar
                  value={testSearch}
                  onChange={(value) => {
                    setTestSearch(value);
                    setTestPage(0);
                  }}
                  placeholder="Search by test code or name"
                />
              </div>
              <FormSelect
                label="Category"
                value={testCategory}
                onChange={(event) => {
                  setTestCategory(event.target.value);
                  setTestPage(0);
                }}
                options={testCategoryOptions}
              />
              <FormSelect
                label="Status"
                value={testActive}
                onChange={(event) => {
                  setTestActive(event.target.value);
                  setTestPage(0);
                }}
                options={[
                  { value: '', label: 'All tests' },
                  { value: 'true', label: 'Active' },
                  { value: 'false', label: 'Inactive' },
                ]}
              />
            </div>
          </FilterPanel>

          <DataTable
            columns={testColumns}
            data={testsQuery.data?.content ?? []}
            rowKey={(test) => test.id}
            loading={testsQuery.isLoading}
            error={testsQuery.isError ? extractErrorMessage(testsQuery.error) : null}
            onRetry={() => testsQuery.refetch()}
            emptyMessage="No lab tests match these filters."
            emptyDescription="Adjust the search, category or status, or add a new test."
            actions={(test) => (
              <div className="flex items-center justify-end gap-1">
                <ProtectedAction permission="LAB_WRITE">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      openEditTest(test);
                    }}
                    className="btn-ghost btn-sm"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit
                  </button>
                </ProtectedAction>
                <ConfirmButton
                  permission="LAB_WRITE"
                  label={test.active ? 'Deactivate' : 'Activate'}
                  title={test.active ? 'Deactivate lab test' : 'Activate lab test'}
                  message={
                    test.active
                      ? `Deactivate ${test.name} (${test.code})? It can no longer be added to new requests.`
                      : `Activate ${test.name} (${test.code}) for new requests?`
                  }
                  confirmLabel={test.active ? 'Deactivate' : 'Activate'}
                  destructive={test.active}
                  className="btn-sm"
                  onConfirm={async () => {
                    await testStatusMutation.mutateAsync(test);
                  }}
                />
              </div>
            )}
          />
          {!testsQuery.isError ? (
            <Pagination
              page={testPage}
              size={testSize}
              totalElements={testsTotal}
              totalPages={
                testsQuery.data?.totalPages ?? Math.max(1, Math.ceil(testsTotal / testSize))
              }
              onPageChange={setTestPage}
            />
          ) : null}
        </div>
      ) : (
        <div className="space-y-4" role="tabpanel" aria-label="Requests">
          <FilterPanel
            onReset={() => {
              setRequestStatus('');
              setRequestPage(0);
            }}
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <FormSelect
                label="Status"
                value={requestStatus}
                onChange={(event) => {
                  setRequestStatus(event.target.value);
                  setRequestPage(0);
                }}
                options={STATUS_FILTER_OPTIONS}
              />
              <div className="flex items-end pb-1 text-sm text-slate-500 md:col-span-1 xl:col-span-3">
                {requestsTotal} request{requestsTotal === 1 ? '' : 's'} at this branch
              </div>
            </div>
          </FilterPanel>

          <DataTable
            columns={requestColumns}
            data={requestsQuery.data?.content ?? []}
            rowKey={(request) => request.id}
            loading={requestsQuery.isLoading}
            error={requestsQuery.isError ? extractErrorMessage(requestsQuery.error) : null}
            onRetry={() => requestsQuery.refetch()}
            emptyMessage="No lab requests match this status."
            emptyDescription="Try another status or create a new request."
            actions={(request) => renderRequestActions(request)}
          />
          {!requestsQuery.isError ? (
            <Pagination
              page={requestPage}
              size={requestSize}
              totalElements={requestsTotal}
              totalPages={
                requestsQuery.data?.totalPages ??
                Math.max(1, Math.ceil(requestsTotal / requestSize))
              }
              onPageChange={setRequestPage}
            />
          ) : null}
        </div>
      )}

      {/* Catalog create / edit */}
      <Modal
        open={testFormOpen}
        onClose={closeTestForm}
        title={editingTestId !== null ? 'Edit lab test' : 'Add lab test'}
        description="Catalog entries are priced per branch, or organization-wide when no branch is set."
        size="lg"
      >
        <form
          onSubmit={handleTestSubmit((values) => saveTestMutation.mutate(values))}
          className="space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormInput
              label="Code"
              required
              placeholder="e.g. CBC"
              error={testErrors.code?.message}
              {...registerTest('code')}
            />
            <FormInput
              label="Name"
              required
              placeholder="e.g. Complete blood count"
              error={testErrors.name?.message}
              {...registerTest('name')}
            />
            <FormInput
              label="Category"
              required
              placeholder="e.g. Hematology"
              error={testErrors.category?.message}
              {...registerTest('category')}
            />
            <FormInput
              label="Price"
              required
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="0.00"
              error={testErrors.price?.message}
              {...registerTest('price')}
            />
            <FormInput
              label="Unit"
              placeholder="e.g. g/dL"
              error={testErrors.unit?.message}
              {...registerTest('unit')}
            />
            <FormInput
              label="Reference range"
              placeholder="e.g. 12.0–15.5"
              error={testErrors.referenceRange?.message}
              {...registerTest('referenceRange')}
            />
            <FormSelect
              label="Branch"
              hint="Organization-wide entries are available at every branch in the organization."
              options={testBranchOptions}
              error={testErrors.branchId?.message}
              {...registerTest('branchId')}
            />
            <FormSelect
              label="Status"
              required
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ]}
              error={testErrors.active?.message}
              {...registerTest('active')}
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => closeTestForm(false)}
              disabled={saveTestMutation.isPending}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveTestMutation.isPending}
              className="btn-primary"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {saveTestMutation.isPending
                ? 'Saving…'
                : editingTestId !== null
                  ? 'Save changes'
                  : 'Add lab test'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Create request */}
      <Modal
        open={createOpen}
        onClose={closeCreateRequest}
        title="New lab request"
        description={`Branch: ${branchNameById.get(currentBranchId) ?? `Branch #${currentBranchId}`}`}
        size="xl"
      >
        <form onSubmit={submitCreateRequest} className="space-y-4" noValidate>
          {createError ? (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {createError}
            </p>
          ) : null}

          <div>
            <label htmlFor="lab-request-patient" className="form-label">
              Patient <span className="text-red-600" aria-hidden="true">*</span>
            </label>
            {selectedPatient ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
                <div>
                  <p className="text-sm font-medium text-slate-900">{selectedPatient.fullName}</p>
                  <p className="text-xs text-slate-500">
                    {selectedPatient.patientNumber || `Patient #${selectedPatient.id}`}
                    {selectedPatient.phone ? ` · ${selectedPatient.phone}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPatient(null)}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  Change
                </button>
              </div>
            ) : (
              <>
                <input
                  id="lab-request-patient"
                  type="text"
                  value={patientSearch}
                  onChange={(event) => setPatientSearch(event.target.value)}
                  placeholder="Search patient by name, phone or number"
                  className="input-field"
                  autoComplete="off"
                />
                {patientLookupQuery.isFetching ? (
                  <p className="mt-1 text-xs text-slate-500">Searching…</p>
                ) : patientLookupQuery.isError ? (
                  <p className="mt-1 text-xs text-red-600">
                    {extractErrorMessage(patientLookupQuery.error, 'Patient search failed.')}
                  </p>
                ) : debouncedPatientSearch.trim().length >= 2 &&
                  (patientLookupQuery.data?.length ?? 0) === 0 ? (
                  <p className="mt-1 text-xs text-slate-500">No patient matches that search.</p>
                ) : null}
                {(patientLookupQuery.data?.length ?? 0) > 0 ? (
                  <ul className="mt-1 max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                    {patientLookupQuery.data?.map((patient) => (
                      <li key={patient.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPatient(patient);
                            setPatientSearch('');
                            setCreateError(null);
                          }}
                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50"
                        >
                          <span>
                            <span className="font-medium text-slate-900">{patient.fullName}</span>
                            <span className="ml-2 text-xs text-slate-500">
                              {patient.patientNumber}
                            </span>
                          </span>
                          <span className="text-xs text-slate-500">{patient.phone || ''}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </div>

          <FormSelect
            label="Requesting doctor"
            required
            value={requestDoctorId}
            onChange={(event) => setRequestDoctorId(event.target.value)}
            options={[
              {
                value: '',
                label: requestDoctorsQuery.isLoading ? 'Loading doctors…' : 'Select doctor',
              },
              ...requestDoctorOptions,
            ]}
          />

          <div>
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium text-slate-700">
                Tests <span className="text-red-600" aria-hidden="true">*</span>
              </span>
              {selectedTestIds.length > 0 ? (
                <span className="text-xs text-slate-500">
                  {selectedTestIds.length} selected · {formatCurrency(selectedTestsTotal)}
                </span>
              ) : null}
            </div>
            {activeTestsQuery.isLoading ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                Loading active lab tests…
              </p>
            ) : activeTestsQuery.isError ? (
              <p className="text-sm text-red-600">
                {extractErrorMessage(activeTestsQuery.error, 'Could not load lab tests.')}
              </p>
            ) : activeTests.length === 0 ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                No active lab tests are available at this branch.
              </p>
            ) : (
              <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                {activeTests.map((test) => (
                  <li key={test.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={selectedTestIds.includes(test.id)}
                        onChange={(event) => toggleTestSelection(test.id, event.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 accent-blue-600"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900">
                          {test.name}
                        </span>
                        <span className="block text-xs text-slate-500">
                          <span className="font-mono">{test.code}</span>
                          {test.category ? ` · ${test.category}` : ''}
                        </span>
                      </span>
                      <span className="text-sm font-medium text-slate-700">
                        {formatCurrency(test.price)}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <FormTextarea
            label="Notes"
            hint="Optional. Sent with the request to the laboratory."
            rows={3}
            maxLength={1000}
            value={requestNotes}
            onChange={(event) => setRequestNotes(event.target.value)}
            placeholder="Clinical indication or collection instructions"
          />

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => closeCreateRequest(false)}
              disabled={createRequestMutation.isPending}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createRequestMutation.isPending}
              className="btn-primary"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {createRequestMutation.isPending ? 'Creating…' : 'Create request'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Request detail */}
      <Modal
        open={detailRequest !== null}
        onClose={() => setDetailRequest(null)}
        title={detailRequest ? `Lab request ${detailRequest.requestNumber}` : 'Lab request'}
        size="xl"
      >
        {detailRequest ? (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm md:grid-cols-4">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Patient</dt>
                <dd className="mt-0.5 text-slate-800">
                  {detailRequest.patientName?.trim() || `Patient #${detailRequest.patientId}`}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Doctor</dt>
                <dd className="mt-0.5 text-slate-800">
                  {detailRequest.doctorName?.trim() ||
                    (detailRequest.doctorId ? `Doctor #${detailRequest.doctorId}` : '—')}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Technician</dt>
                <dd className="mt-0.5 text-slate-800">
                  {detailRequest.technicianName?.trim() ||
                    (detailRequest.assignedTechnicianId
                      ? `User #${detailRequest.assignedTechnicianId}`
                      : 'Unassigned')}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Status</dt>
                <dd className="mt-0.5">
                  <StatusBadge status={normalizeStatus(detailRequest.status)} />
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Requested</dt>
                <dd className="mt-0.5 text-slate-700">{formatDateTime(detailRequest.requestedAt)}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Sample collected</dt>
                <dd className="mt-0.5 text-slate-700">
                  {detailRequest.sampleCollectedAt
                    ? formatDateTime(detailRequest.sampleCollectedAt)
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Completed</dt>
                <dd className="mt-0.5 text-slate-700">
                  {detailRequest.completedAt ? formatDateTime(detailRequest.completedAt) : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Verified / Released</dt>
                <dd className="mt-0.5 text-slate-700">
                  {detailRequest.verifiedAt ? formatDateTime(detailRequest.verifiedAt) : '—'}
                  {' / '}
                  {detailRequest.releasedAt ? formatDateTime(detailRequest.releasedAt) : '—'}
                </dd>
              </div>
            </dl>

            {detailRequest.notes?.trim() ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                {detailRequest.notes}
              </p>
            ) : null}

            {(detailRequest.items?.length ?? 0) === 0 ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                This request has no test items.
              </p>
            ) : (
              <div className="overflow-auto rounded-lg border border-slate-200">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th scope="col" className="border-b border-slate-200 px-3 py-2">Test</th>
                      <th scope="col" className="border-b border-slate-200 px-3 py-2">Status</th>
                      <th scope="col" className="border-b border-slate-200 px-3 py-2">Result</th>
                      <th scope="col" className="border-b border-slate-200 px-3 py-2">Reference range</th>
                      <th scope="col" className="border-b border-slate-200 px-3 py-2">Flag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(detailRequest.items ?? []).map((item) => {
                      const unit = item.resultUnit ?? item.unit ?? '';
                      return (
                        <tr key={item.id}>
                          <td className="px-3 py-2.5">
                            <span className="font-medium text-slate-900">{item.testName}</span>{' '}
                            <span className="font-mono text-xs text-slate-400">{item.testCode}</span>
                          </td>
                          <td className="px-3 py-2.5">
                            {item.status ? (
                              <StatusBadge status={normalizeStatus(item.status)} />
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">
                            {item.resultValue?.trim()
                              ? `${item.resultValue}${unit ? ` ${unit}` : ''}`
                              : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {item.referenceRange?.trim() || '—'}
                          </td>
                          <td className="px-3 py-2.5">
                            {item.flag?.trim() ? (
                              <StatusBadge status={item.flag} />
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4">
              {renderRequestActions(detailRequest)}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Assign technician */}
      <Modal
        open={assignRequest !== null}
        onClose={() => {
          if (assignMutation.isPending) return;
          setAssignRequest(null);
          setTechnicianId('');
        }}
        title="Assign technician"
        description={assignRequest ? assignRequest.requestNumber : undefined}
        size="md"
      >
        <form onSubmit={submitAssign} className="space-y-4">
          <FormSelect
            label="Laboratory technician"
            required
            value={technicianId}
            onChange={(event) => setTechnicianId(event.target.value)}
            options={[
              {
                value: '',
                label: techniciansQuery.isLoading
                  ? 'Loading technicians…'
                  : 'Select technician',
              },
              ...(techniciansQuery.data?.content ?? []).map((user) => ({
                value: String(user.id),
                label: `${user.fullName} · ${user.email}`,
              })),
            ]}
          />
          {techniciansQuery.isError ? (
            <p className="text-sm text-red-600">
              {extractErrorMessage(techniciansQuery.error, 'Could not load technicians.')}
            </p>
          ) : !techniciansQuery.isLoading &&
            (techniciansQuery.data?.content.length ?? 0) === 0 ? (
            <p className="text-sm text-slate-500">
              No laboratory technician users are assigned to this branch.
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setAssignRequest(null)}
              disabled={assignMutation.isPending}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={assignMutation.isPending || !technicianId}
              className="btn-primary"
            >
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              {assignMutation.isPending ? 'Assigning…' : 'Assign technician'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Cancel request */}
      <Modal
        open={cancelRequest !== null}
        onClose={() => {
          if (cancelMutation.isPending) return;
          setCancelRequest(null);
          setCancelReason('');
          setCancelError(null);
        }}
        title="Cancel lab request"
        description={cancelRequest ? cancelRequest.requestNumber : undefined}
        size="md"
      >
        <form onSubmit={submitCancel} className="space-y-4">
          {cancelError ? (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {cancelError}
            </p>
          ) : null}
          <FormTextarea
            label="Cancellation reason"
            required
            rows={3}
            maxLength={500}
            value={cancelReason}
            onChange={(event) => setCancelReason(event.target.value)}
            placeholder="Why is this request being cancelled?"
          />
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setCancelRequest(null)}
              disabled={cancelMutation.isPending}
              className="btn-secondary"
            >
              Keep request
            </button>
            <button
              type="submit"
              disabled={cancelMutation.isPending}
              className="btn-danger"
            >
              <Ban className="h-4 w-4" aria-hidden="true" />
              {cancelMutation.isPending ? 'Cancelling…' : 'Cancel request'}
            </button>
          </div>
        </form>
      </Modal>

      <ResultEntryModal
        open={resultDetail !== null}
        onClose={() => setResultDetail(null)}
        items={resultItems}
        requestNumber={resultDetail?.requestNumber}
        patientLabel={
          resultDetail
            ? resultDetail.patientName?.trim() || `Patient #${resultDetail.patientId}`
            : null
        }
        submitting={resultsMutation.isPending}
        onSubmit={async (lines) => {
          await resultsMutation.mutateAsync(lines);
        }}
      />

      <ConfirmationDialog
        open={pendingAction !== null}
        onClose={() => {
          if (!actionMutation.isPending) setPendingAction(null);
        }}
        onConfirm={() => {
          if (pendingAction) {
            actionMutation.mutate({ id: pendingAction.request.id, action: pendingAction.action });
          }
        }}
        title={pendingMeta?.title ?? ''}
        message={
          pendingAction && pendingMeta
            ? `${pendingMeta.verb} ${pendingAction.request.requestNumber}?`
            : ''
        }
        confirmLabel={pendingMeta?.confirmLabel ?? 'Confirm'}
        loading={actionMutation.isPending}
      />
    </div>
  );
}
