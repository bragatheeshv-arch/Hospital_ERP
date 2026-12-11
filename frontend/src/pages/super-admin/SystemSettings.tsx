import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Pencil } from 'lucide-react';
import { API_V1, http } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import { EmptyState } from '@/components/EmptyState';
import { FilterPanel } from '@/components/FilterPanel';
import { FormInput } from '@/components/FormInput';
import { FormSelect } from '@/components/FormSelect';
import { FormTextarea } from '@/components/FormTextarea';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { SearchBar } from '@/components/SearchBar';
import { extractErrorMessage, extractFieldErrors } from '@/utils/errors';

/**
 * Key/value system settings.
 *
 * Backend contract (`SettingsController` / `SettingsService`):
 * - `GET /api/v1/settings` (`SETTINGS_READ`) returns a plain array. Rows are
 *   merged platform-default first, then this organization's overrides, so a
 *   key with `platformDefault: false` shadows the platform value.
 * - `PUT /api/v1/settings/{key}` (`SETTINGS_WRITE`) accepts
 *   `{ value, description, platformDefault }`. Writing the platform-default
 *   scope requires the `SUPER_ADMIN` role; anyone else writes an
 *   organization-scoped row for the same key.
 *
 * The shared `SettingDto`/`SettingListParams` types describe a paginated
 * shape with `id`/`category`/`valueType` that the backend does not return,
 * so this page types the wire record locally and reads/writes via `http` —
 * the same pattern `CentralDashboard` uses for the reports payload. The
 * edit scope selector mirrors the server rule: the platform option is
 * disabled unless the caller is a super administrator, and editing a
 * platform row as anyone else saves an organization override.
 */

interface SettingRecord {
  key: string;
  value: string;
  description: string | null;
  organizationId: number | null;
  platformDefault: boolean;
}

const settingSchema = z.object({
  value: z.string().max(2000, 'Maximum 2000 characters'),
  description: z.string().max(250, 'Maximum 250 characters'),
});

type SettingFormValues = z.infer<typeof settingSchema>;

const SCOPE_FILTER_OPTIONS = [
  { value: 'all', label: 'All scopes' },
  { value: 'platform', label: 'Platform defaults' },
  { value: 'organization', label: 'Organization overrides' },
];

function ScopeBadge({ platformDefault }: { platformDefault: boolean }) {
  return platformDefault ? (
    <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-600/20">
      Platform default
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-500/20">
      Organization
    </span>
  );
}

export default function SystemSettings() {
  const { hasPermission, hasRole } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();
  const canRead = hasPermission('SETTINGS_READ');
  const canWrite = hasPermission('SETTINGS_WRITE');
  const isSuperAdmin = hasRole('SUPER_ADMIN');

  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState('all');
  const [editing, setEditing] = useState<SettingRecord | null>(null);
  const [platformScope, setPlatformScope] = useState(false);

  const form = useForm<SettingFormValues>({
    resolver: zodResolver(settingSchema),
    defaultValues: { value: '', description: '' },
  });

  const settingsQuery = useQuery({
    queryKey: ['super-admin', 'settings'],
    queryFn: async () => {
      const result = await http.get<SettingRecord[]>(`${API_V1}/settings`);
      return Array.isArray(result) ? result : [];
    },
    enabled: canRead,
  });

  const settings = useMemo(() => {
    const all = settingsQuery.data ?? [];
    const term = search.trim().toLowerCase();
    return all.filter((setting) => {
      if (scopeFilter === 'platform' && !setting.platformDefault) return false;
      if (scopeFilter === 'organization' && setting.platformDefault) return false;
      if (!term) return true;
      return [setting.key, setting.value ?? '', setting.description ?? ''].some((field) =>
        field.toLowerCase().includes(term),
      );
    });
  }, [settingsQuery.data, search, scopeFilter]);

  const updateMutation = useMutation({
    mutationFn: (variables: {
      key: string;
      value: string;
      description: string;
      platformDefault: boolean;
    }) =>
      http.put<SettingRecord>(`${API_V1}/settings/${encodeURIComponent(variables.key)}`, {
        value: variables.value,
        description: variables.description,
        platformDefault: variables.platformDefault,
      }),
    onSuccess: (setting) => {
      void queryClient.invalidateQueries({ queryKey: ['super-admin', 'settings'] });
      push({
        type: 'success',
        message: `Setting ${setting.key} saved as ${
          setting.platformDefault ? 'a platform default' : 'an organization override'
        }.`,
      });
      setEditing(null);
    },
    onError: (error) => {
      const fieldErrors = extractFieldErrors(error);
      Object.entries(fieldErrors).forEach(([field, message]) => {
        if (field === 'value' || field === 'description') {
          form.setError(field, { message });
        }
      });
      push({ type: 'error', message: extractErrorMessage(error) });
    },
  });

  function openEditor(setting: SettingRecord) {
    setEditing(setting);
    form.reset({ value: setting.value ?? '', description: setting.description ?? '' });
    // Preserve the row's scope when the caller may write it; otherwise the
    // save falls back to an organization override for the same key.
    setPlatformScope(setting.platformDefault && isSuperAdmin);
  }

  function closeEditor() {
    setEditing(null);
  }

  function submit(values: SettingFormValues) {
    if (!editing) return;
    if (platformScope && !isSuperAdmin) {
      push({
        type: 'error',
        message: 'Only a super administrator may write platform-default settings.',
      });
      return;
    }
    updateMutation.mutate({
      key: editing.key,
      value: values.value,
      description: values.description.trim(),
      platformDefault: platformScope,
    });
  }

  const columns: DataTableColumn<SettingRecord>[] = [
    {
      key: 'key',
      header: 'Key',
      render: (setting) => (
        <div className="min-w-0">
          <span className="font-mono text-sm font-medium text-slate-900">{setting.key}</span>
          {setting.description ? (
            <p className="mt-0.5 max-w-sm truncate text-xs text-slate-500" title={setting.description}>
              {setting.description}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'value',
      header: 'Value',
      render: (setting) =>
        setting.value ? (
          <span className="block max-w-md truncate text-sm text-slate-700" title={setting.value}>
            {setting.value}
          </span>
        ) : (
          <span className="text-sm text-slate-400">(empty)</span>
        ),
    },
    {
      key: 'scope',
      header: 'Scope',
      render: (setting) => <ScopeBadge platformDefault={setting.platformDefault} />,
    },
    {
      key: 'organizationId',
      header: 'Organization ID',
      render: (setting) => (
        <span className="text-sm tabular-nums text-slate-600">
          {setting.organizationId == null ? '—' : `#${setting.organizationId}`}
        </span>
      ),
    },
  ];

  const watchedValue = form.watch('value') ?? '';

  return (
    <div className="space-y-6">
      <PageHeader
        title="System settings"
        description="Platform defaults and this organization's overrides, merged by key."
        breadcrumb={[{ label: 'Administration', to: '/admin' }, { label: 'System settings' }]}
      />

      {canRead ? (
        <>
          <FilterPanel
            onReset={() => {
              setSearch('');
              setScopeFilter('all');
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2 lg:col-span-1">
                <SearchBar
                  value={search}
                  onChange={setSearch}
                  placeholder="Search key, value or description…"
                />
              </div>
              <FormSelect
                label="Scope"
                options={SCOPE_FILTER_OPTIONS}
                value={scopeFilter}
                onChange={(event) => setScopeFilter(event.target.value)}
              />
            </div>
          </FilterPanel>

          <DataTable<SettingRecord>
            columns={columns}
            data={settings}
            rowKey={(setting) => setting.key}
            loading={settingsQuery.isLoading}
            error={
              settingsQuery.isError ? extractErrorMessage(settingsQuery.error) : null
            }
            onRetry={() => settingsQuery.refetch()}
            emptyMessage="No settings found"
            emptyDescription="Adjust the search or scope filter, or check back once settings are seeded."
            actions={
              canWrite
                ? (setting) => (
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => openEditor(setting)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </button>
                  )
                : undefined
            }
          />
        </>
      ) : (
        <div className="card">
          <EmptyState
            title="Settings access required"
            description="Your account does not carry the SETTINGS_READ permission."
          />
        </div>
      )}

      <Modal
        open={Boolean(editing)}
        onClose={closeEditor}
        title={editing ? `Edit ${editing.key}` : 'Edit setting'}
        description={
          editing?.platformDefault
            ? isSuperAdmin
              ? 'This is a platform default inherited by every organization. Choose the scope to save under.'
              : 'This is a platform default. Saving writes an organization override for this key instead of changing the platform value.'
            : 'Saving writes this organization’s value for the key.'
        }
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={closeEditor}>
              Cancel
            </button>
            <button
              type="submit"
              form="setting-form"
              className="btn-primary"
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? 'Saving…' : 'Save setting'}
            </button>
          </>
        }
      >
        {editing ? (
          <form
            id="setting-form"
            className="space-y-4"
            onSubmit={form.handleSubmit(submit)}
            noValidate
          >
            <FormInput label="Key" value={editing.key} disabled readOnly className="font-mono" />

            <fieldset>
              <legend className="form-label">Save as</legend>
              <div className="space-y-2">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 px-3 py-2.5 has-checked:border-blue-500 has-checked:bg-blue-50/60">
                  <input
                    type="radio"
                    name="setting-scope"
                    checked={!platformScope}
                    onChange={() => setPlatformScope(false)}
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">
                      Organization override
                    </span>
                    <span className="block text-xs text-slate-500">
                      Applies only to this organization and shadows any platform default.
                    </span>
                  </span>
                </label>
                <label
                  className={`flex items-start gap-2.5 rounded-lg border border-slate-200 px-3 py-2.5 ${
                    isSuperAdmin
                      ? 'cursor-pointer has-checked:border-blue-500 has-checked:bg-blue-50/60'
                      : 'cursor-not-allowed opacity-60'
                  }`}
                >
                  <input
                    type="radio"
                    name="setting-scope"
                    checked={platformScope}
                    disabled={!isSuperAdmin}
                    onChange={() => setPlatformScope(true)}
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">
                      Platform default
                    </span>
                    <span className="block text-xs text-slate-500">
                      {isSuperAdmin
                        ? 'Applies to every organization that has no override for this key.'
                        : 'Requires the SUPER_ADMIN role.'}
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>

            <FormTextarea
              label="Value"
              rows={4}
              hint={`${watchedValue.length} / 2000 characters`}
              error={form.formState.errors.value?.message}
              {...form.register('value')}
            />
            <FormTextarea
              label="Description"
              rows={2}
              hint="Shown wherever this setting is listed. Blank clears it."
              error={form.formState.errors.description?.message}
              {...form.register('description')}
            />
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
