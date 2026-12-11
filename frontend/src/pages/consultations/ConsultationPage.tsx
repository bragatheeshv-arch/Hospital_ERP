import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { Pagination } from '../../components/Pagination';
import { FilterPanel } from '../../components/FilterPanel';
import { FormSelect } from '../../components/FormSelect';
import { DatePicker } from '../../components/DatePicker';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { extractErrorMessage } from '../../utils/errors';
import { formatDate } from '../../utils/format';
import { useConsultationDirectory } from './useConsultationDirectory';
import { PatientPicker } from './PatientPicker';
import { ConsultationCreateModal } from './ConsultationCreateModal';
import { listConsultations } from './api';
import type { ConsultationDto, PatientSummary } from './types';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'FINALIZED', label: 'Finalized' },
  { value: 'AMENDED', label: 'Amended' },
];

export default function ConsultationPage() {
  const navigate = useNavigate();
  const { currentBranchId, hasPermission } = useAuth();
  const canWrite = hasPermission('CONSULTATION_WRITE');

  const [patient, setPatient] = useState<PatientSummary | null>(null);
  const [doctorId, setDoctorId] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [createOpen, setCreateOpen] = useState(false);

  const directory = useConsultationDirectory(currentBranchId);

  const doctorOptions = useMemo(() => {
    const options = [...directory.doctors.values()]
      .sort((left, right) => left.fullName.localeCompare(right.fullName))
      .map((doctor) => ({
        value: doctor.id,
        label: doctor.specialization
          ? `${doctor.fullName} · ${doctor.specialization}`
          : doctor.fullName,
      }));
    return [{ value: '', label: 'All doctors' }, ...options];
  }, [directory.doctors]);

  const listQuery = useQuery({
    queryKey: [
      'consultations',
      {
        branchId: currentBranchId,
        patientId: patient?.id ?? null,
        doctorId,
        status,
        from,
        to,
        page,
        size,
      },
    ],
    queryFn: () =>
      listConsultations({
        branchId: currentBranchId ?? undefined,
        patientId: patient?.id,
        doctorId: doctorId ? Number(doctorId) : undefined,
        status: status || undefined,
        from: from || undefined,
        to: to || undefined,
        page,
        size,
      }),
    placeholderData: keepPreviousData,
  });

  const rows = listQuery.data?.content ?? [];

  const columns: DataTableColumn<ConsultationDto>[] = [
    {
      key: 'date',
      header: 'Date',
      width: '10rem',
      render: (row) => (
        <div>
          <p className="text-sm font-medium text-slate-900">{formatDate(row.createdAt)}</p>
          <p className="text-xs text-slate-500">{formatDate(row.createdAt, 'h:mm a')}</p>
        </div>
      ),
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (row) => {
        const record = directory.patients.get(row.patientId);
        return (
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900">
              {directory.patientName(row.patientId)}
            </p>
            {record?.patientNumber ? (
              <p className="text-xs text-slate-500">{record.patientNumber}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'doctor',
      header: 'Doctor',
      render: (row) => (
        <span className="text-sm text-slate-700">{directory.doctorName(row.doctorId)}</span>
      ),
    },
    {
      key: 'diagnosis',
      header: 'Diagnosis summary',
      render: (row) => (
        <p
          className="max-w-xs truncate text-sm text-slate-700 xl:max-w-md"
          title={row.diagnosisSummary ?? undefined}
        >
          {row.diagnosisSummary?.trim() || '—'}
        </p>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: '9rem',
      render: (row) => <StatusBadge status={row.status} />,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Consultations"
        description="Clinical encounters, diagnoses and prescription authoring for the selected branch."
        actions={
          canWrite ? (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              disabled={currentBranchId === null}
              title={
                currentBranchId === null
                  ? 'Select a branch before creating a consultation'
                  : 'Record a new consultation'
              }
              className="btn-primary"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New consultation
            </button>
          ) : null
        }
      />

      <FilterPanel
        onReset={() => {
          setPatient(null);
          setDoctorId('');
          setStatus('');
          setFrom('');
          setTo('');
          setPage(0);
        }}
      >
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="xl:col-span-2">
            <PatientPicker
              label="Patient"
              selected={patient}
              onSelect={(next) => {
                setPatient(next);
                setPage(0);
              }}
              branchId={currentBranchId}
            />
          </div>

          <FormSelect
            label="Doctor"
            options={doctorOptions}
            value={doctorId}
            onChange={(event) => {
              setDoctorId(event.target.value);
              setPage(0);
            }}
          />

          <FormSelect
            label="Status"
            options={STATUS_OPTIONS}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(0);
            }}
          />

          <DatePicker
            label="From date"
            value={from}
            max={to || undefined}
            onChange={(event) => {
              setFrom(event.target.value);
              setPage(0);
            }}
          />

          <DatePicker
            label="To date"
            value={to}
            min={from || undefined}
            onChange={(event) => {
              setTo(event.target.value);
              setPage(0);
            }}
          />
        </div>
      </FilterPanel>

      <div className="space-y-3">
        <DataTable
          columns={columns}
          data={rows}
          rowKey={(row) => row.id}
          loading={listQuery.isLoading}
          error={listQuery.isError ? extractErrorMessage(listQuery.error) : null}
          onRetry={() => listQuery.refetch()}
          emptyMessage="No consultations found"
          emptyDescription="Adjust the filters or record the first consultation for this branch."
          onRowClick={(row) => navigate(`/branch/consultations/${row.id}`)}
          actions={(row) => (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                navigate(`/branch/consultations/${row.id}`);
              }}
              className="text-xs font-medium text-blue-600 transition-colors hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              Open
            </button>
          )}
        />

        {listQuery.data ? (
          <Pagination
            page={listQuery.data.page}
            size={listQuery.data.size}
            totalElements={listQuery.data.totalElements}
            totalPages={listQuery.data.totalPages}
            onPageChange={setPage}
            onSizeChange={(next) => {
              setSize(next);
              setPage(0);
            }}
          />
        ) : null}
      </div>

      {canWrite ? (
        <ConsultationCreateModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          branchId={currentBranchId}
        />
      ) : null}
    </div>
  );
}
