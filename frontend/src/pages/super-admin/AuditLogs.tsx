import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye } from 'lucide-react';
import { auditApi } from '@/services/audit';
import { useAuth } from '@/context/AuthContext';
import { useDebounce } from '@/hooks/useDebounce';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { FilterPanel } from '@/components/FilterPanel';
import { FormInput } from '@/components/FormInput';
import { FormSelect } from '@/components/FormSelect';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { Pagination } from '@/components/Pagination';
import { SearchBar } from '@/components/SearchBar';
import { StatusBadge } from '@/components/StatusBadge';
import type { AuditLogDto, AuditLogParams } from '@/types/domain';
import { extractErrorMessage } from '@/utils/errors';
import { formatDateTime, humanize } from '@/utils/format';
import {
  buildCsv,
  dayEndIso,
  dayStartIso,
  downloadCsv,
  toBranchOptions,
  useBranchOptions,
} from './shared';

/**
 * Append-only audit trail.
 *
 * Backend contract (`AuditLogController` / `AuditLogQueryService`):
 * - `GET /api/v1/audit-logs?search=&action=&branchId=&from=&to=&page=&size=`
 *   (`AUDIT_READ`) returns a `PageResponse`, newest first.
 * - `search` matches user email, entity id and details (case-insensitive
 *   substring); `action` is an exact match after upper-casing.
 * - `from`/`to` are ISO instants, so picked days are expanded with
 *   `dayStartIso`/`dayEndIso`. Scope (organization + accessible branches)
 *   is enforced server-side.
 *
 * The shared `AuditLogParams` type names the range `fromDate`/`toDate` and
 * has no `branchId`/`from`/`to`, so the wire params are cast rather than
 * renamed — the backend would silently ignore the wrong keys. Pagination
 * is plain page/size state because the shared `usePagination` hook clamps
 * against a total that only exists after this query resolves.
 */

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-sm text-slate-800">{children}</dd>
    </div>
  );
}

export default function AuditLogs() {
  const { hasPermission } = useAuth();
  const canRead = hasPermission('AUDIT_READ');

  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selected, setSelected] = useState<AuditLogDto | null>(null);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);

  const debouncedSearch = useDebounce(search, 300);
  const debouncedAction = useDebounce(action, 300);

  useEffect(() => {
    setPage(0);
  }, [debouncedSearch, debouncedAction, branchFilter, fromDate, toDate]);

  const branchOptionsQuery = useBranchOptions(canRead);
  const branchOptions = useMemo(
    () => [
      { value: 'all', label: 'All branches' },
      ...toBranchOptions(branchOptionsQuery.data?.content),
    ],
    [branchOptionsQuery.data],
  );

  const branchNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const branch of branchOptionsQuery.data?.content ?? []) {
      map.set(branch.id, branch.name);
    }
    return map;
  }, [branchOptionsQuery.data]);

  const auditQuery = useQuery({
    queryKey: [
      'super-admin',
      'audit-logs',
      page,
      size,
      debouncedSearch,
      debouncedAction,
      branchFilter,
      fromDate,
      toDate,
    ],
    queryFn: () =>
      auditApi.listAuditLogs({
        page,
        size,
        search: debouncedSearch.trim() || undefined,
        action: debouncedAction.trim().toUpperCase() || undefined,
        branchId: branchFilter === 'all' ? undefined : Number(branchFilter),
        from: dayStartIso(fromDate),
        to: dayEndIso(toDate),
      } as unknown as AuditLogParams),
    enabled: canRead,
  });

  const rows = auditQuery.data?.content ?? [];
  const totalElements = auditQuery.data?.totalElements ?? 0;
  const totalPages = auditQuery.data?.totalPages ?? 1;

  // If a filter change shrinks the result set under the current page, step
  // back to the last valid page instead of showing an empty table.
  useEffect(() => {
    if (totalPages > 0 && page >= totalPages) {
      setPage(Math.max(0, totalPages - 1));
    }
  }, [page, totalPages]);

  function handleSizeChange(nextSize: number) {
    setSize(nextSize);
    setPage(0);
  }

  function branchLabel(branchId: number | null | undefined): string {
    if (branchId == null) return 'Organization-wide';
    return branchNameById.get(branchId) ?? `Branch #${branchId}`;
  }

  function exportPageCsv() {
    if (rows.length === 0) return;
    downloadCsv(
      'audit-logs.csv',
      buildCsv(rows, [
        { label: 'Time', value: (row) => row.createdAt ?? '' },
        { label: 'Action', value: (row) => row.action },
        { label: 'Actor', value: (row) => row.userEmail ?? '' },
        { label: 'Actor ID', value: (row) => row.userId ?? '' },
        { label: 'Entity type', value: (row) => row.entityType ?? '' },
        { label: 'Entity ID', value: (row) => row.entityId ?? '' },
        { label: 'Branch', value: (row) => branchLabel(row.branchId) },
        { label: 'Details', value: (row) => row.details ?? '' },
        { label: 'Correlation ID', value: (row) => row.correlationId ?? '' },
        { label: 'IP address', value: (row) => row.ipAddress ?? '' },
      ]),
    );
  }

  const columns: DataTableColumn<AuditLogDto>[] = [
    {
      key: 'createdAt',
      header: 'Time',
      render: (row) => (
        <span className="whitespace-nowrap text-sm text-slate-600">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (row) => <StatusBadge status={row.action} label={humanize(row.action)} />,
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-sm text-slate-800">{row.userEmail ?? '—'}</p>
          {row.userId != null ? (
            <p className="text-xs tabular-nums text-slate-500">User #{row.userId}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'entity',
      header: 'Entity',
      render: (row) => (
        <div className="min-w-0">
          <p className="text-sm text-slate-800">{row.entityType ?? '—'}</p>
          {row.entityId ? (
            <p className="truncate font-mono text-xs text-slate-500">#{row.entityId}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'branch',
      header: 'Branch',
      render: (row) => (
        <span className="text-sm text-slate-600">{branchLabel(row.branchId)}</span>
      ),
    },
    {
      key: 'details',
      header: 'Details',
      render: (row) => (
        <span className="block max-w-md truncate text-sm text-slate-600" title={row.details ?? undefined}>
          {row.details ?? '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit logs"
        description="Every recorded action across the organization, newest first."
        breadcrumb={[{ label: 'Administration', to: '/admin' }, { label: 'Audit logs' }]}
        actions={
          canRead ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={exportPageCsv}
              disabled={rows.length === 0 || auditQuery.isLoading}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export page CSV
            </button>
          ) : null
        }
      />

      <FilterPanel
        onReset={() => {
          setSearch('');
          setAction('');
          setBranchFilter('all');
          setFromDate('');
          setToDate('');
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search user email, entity ID or details…"
          />
          <FormInput
            label="Action"
            placeholder="e.g. PATIENT_CREATED"
            className="font-mono uppercase"
            value={action}
            onChange={(event) => setAction(event.target.value)}
          />
          <FormSelect
            label="Branch"
            options={branchOptions}
            value={branchFilter}
            onChange={(event) => setBranchFilter(event.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <FormInput
              label="From"
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(event) => setFromDate(event.target.value)}
            />
            <FormInput
              label="To"
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(event) => setToDate(event.target.value)}
            />
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Action is an exact match (case-insensitive). Search covers actor email, entity ID
          and the details text recorded with each event.
        </p>
      </FilterPanel>

      {canRead ? (
        <div className="space-y-3">
          <DataTable<AuditLogDto>
            columns={columns}
            data={rows}
            rowKey={(row) => row.id}
            loading={auditQuery.isLoading}
            error={auditQuery.isError ? extractErrorMessage(auditQuery.error) : null}
            onRetry={() => auditQuery.refetch()}
            emptyMessage="No audit events found"
            emptyDescription="Adjust the filters to widen the period or scope."
            onRowClick={(row) => setSelected(row)}
            actions={(row) => (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={(event) => {
                  event.stopPropagation();
                  setSelected(row);
                }}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Details
              </button>
            )}
          />

          <Pagination
            page={page}
            size={size}
            totalElements={totalElements}
            totalPages={totalPages}
            onPageChange={setPage}
            onSizeChange={handleSizeChange}
          />
        </div>
      ) : (
        <div className="card">
          <EmptyState
            title="Audit access required"
            description="Your account does not carry the AUDIT_READ permission."
          />
        </div>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Audit event — ${humanize(selected.action)}` : 'Audit event'}
        description="Immutable record as written by the backend audit service."
        size="lg"
        footer={
          <button type="button" className="btn-secondary" onClick={() => setSelected(null)}>
            Close
          </button>
        }
      >
        {selected ? (
          <div className="space-y-5">
            <dl className="grid gap-4 sm:grid-cols-2">
              <DetailRow label="Recorded at">
                {formatDateTime(selected.createdAt)}
              </DetailRow>
              <DetailRow label="Action">
                <StatusBadge status={selected.action} label={humanize(selected.action)} />
                <span className="ml-2 font-mono text-xs text-slate-500">{selected.action}</span>
              </DetailRow>
              <DetailRow label="Actor">
                {selected.userEmail ?? '—'}
                {selected.userId != null ? (
                  <span className="block text-xs tabular-nums text-slate-500">
                    User #{selected.userId}
                  </span>
                ) : null}
              </DetailRow>
              <DetailRow label="Branch">{branchLabel(selected.branchId)}</DetailRow>
              <DetailRow label="Entity">
                {selected.entityType ?? '—'}
                {selected.entityId ? (
                  <span className="block font-mono text-xs text-slate-500">
                    #{selected.entityId}
                  </span>
                ) : null}
              </DetailRow>
              <DetailRow label="Organization">
                {selected.organizationId == null ? '—' : `Organization #${selected.organizationId}`}
              </DetailRow>
              <DetailRow label="Correlation ID">
                <span className="font-mono text-xs break-all">{selected.correlationId ?? '—'}</span>
              </DetailRow>
              <DetailRow label="IP address">
                <span className="font-mono text-xs">{selected.ipAddress ?? '—'}</span>
              </DetailRow>
            </dl>

            <div>
              <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Details
              </h3>
              {selected.details ? (
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans text-sm leading-6 text-slate-700">
                  {selected.details}
                </pre>
              ) : (
                <p className="mt-2 text-sm text-slate-400">No details recorded.</p>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
