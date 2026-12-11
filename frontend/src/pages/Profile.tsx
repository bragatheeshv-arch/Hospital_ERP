import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BadgeCheck,
  Building2,
  CalendarClock,
  GitBranch,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { LoadingState } from '@/components/LoadingState';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { authApi } from '@/services/auth';
import { branchesApi } from '@/services/branches';
import { cn } from '@/utils/cn';
import { extractErrorMessage } from '@/utils/errors';
import { humanize, initials } from '@/utils/format';

/**
 * Self-service profile. Identity and scope are read-only by design — changing
 * a home branch or role is an administrative decision, not a profile setting.
 */

export default function Profile() {
  const { user } = useAuth();

  const branchesQuery = useQuery({
    queryKey: ['branches', 'accessible'],
    queryFn: branchesApi.accessible,
    staleTime: 5 * 60_000,
    enabled: Boolean(user),
  });

  if (!user) {
    return <LoadingState />;
  }

  const branchNames = new Map((branchesQuery.data ?? []).map((branch) => [branch.id, branch.name]));
  const userName = user.fullName || user.email;
  const homeBranchId = user.homeBranchId;

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Profile"
        description="Your identity, branch scope and account security."
      />

      {user.mustChangePassword && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Your password was issued by an administrator. Change it below to secure the account.
          </span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Identity card */}
        <section className="card overflow-hidden">
          <div className="h-20 bg-navy-900" aria-hidden="true" />
          <div className="px-6 pb-6">
            <div className="-mt-9 flex items-end justify-between">
              <span className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-white bg-blue-600 text-xl font-semibold text-white shadow-sm">
                {initials(userName)}
              </span>
              <span className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                Active
              </span>
            </div>

            <h2 className="mt-4 text-lg font-semibold tracking-tight text-slate-900">{userName}</h2>
            {user.designation && <p className="mt-0.5 text-sm text-slate-500">{user.designation}</p>}

            <dl className="mt-5 space-y-3 text-sm">
              <div className="flex items-start gap-2.5">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="sr-only">Email</dt>
                  <dd className="break-all text-slate-700">{user.email}</dd>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="sr-only">Organization</dt>
                  <dd className="truncate text-slate-700">{user.organizationName ?? '—'}</dd>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="sr-only">Home branch</dt>
                  <dd className="truncate text-slate-700">
                    {homeBranchId !== null && homeBranchId !== undefined
                      ? (branchNames.get(homeBranchId) ?? `Branch #${homeBranchId}`)
                      : 'No home branch'}
                  </dd>
                </div>
              </div>
            </dl>

            <div className="mt-5">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                Roles
              </p>
              <div className="flex flex-wrap gap-1.5">
                {user.roles.length === 0 && <span className="text-sm text-slate-500">No roles assigned</span>}
                {user.roles.map((role) => (
                  <span
                    key={role}
                    className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700 ring-1 ring-inset ring-blue-200"
                  >
                    <BadgeCheck className="h-3 w-3" aria-hidden="true" />
                    {humanize(role)}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Security + access */}
        <div className="space-y-6 lg:col-span-2">
          <ChangePasswordCard />

          <section className="card p-6">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">Access scope</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Read-only. Scope changes are made by an organization administrator.
            </p>

            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                  Organization
                </dt>
                <dd className="mt-1 text-sm text-slate-800">{user.organizationName ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                  Permissions
                </dt>
                <dd className="mt-1 text-sm text-slate-800">
                  {user.permissions.length} granted module permissions
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                  Branch access
                </dt>
                <dd className="mt-2 flex flex-wrap gap-1.5">
                  {user.branchIds.length === 0 && (
                    <span className="text-sm text-slate-500">
                      All branches (platform super administrator)
                    </span>
                  )}
                  {user.branchIds.map((branchId) => (
                    <span
                      key={branchId}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                        branchId === user.homeBranchId
                          ? 'border-blue-200 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600',
                      )}
                    >
                      {branchNames.get(branchId) ?? `Branch #${branchId}`}
                      {branchId === user.homeBranchId && (
                        <span className="text-[10px] uppercase tracking-wide text-blue-500">home</span>
                      )}
                    </span>
                  ))}
                </dd>
              </div>
            </dl>

            <p className="mt-5 flex items-center gap-1.5 text-[11px] text-slate-400">
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              Sessions are stored per browser tab; a silent refresh keeps you signed in.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

function ChangePasswordCard() {
  const { success, error: toastError } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!currentPassword) {
      setFormError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setFormError('The new password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError('The new password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setFormError('The new password must differ from the current one.');
      return;
    }

    setSaving(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      success('Password changed successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      const message = extractErrorMessage(error, 'Could not change the password.');
      setFormError(message);
      toastError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card p-6">
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-slate-400" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-slate-900">Change password</h2>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Minimum 8 characters. Other sessions keep working until they expire.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        {formError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {formError}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="profile-current-password" className="form-label">
              Current password
            </label>
            <input
              id="profile-current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className="input-field"
            />
          </div>

          <div>
            <label htmlFor="profile-new-password" className="form-label">
              New password
            </label>
            <input
              id="profile-new-password"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="input-field"
            />
          </div>

          <div>
            <label htmlFor="profile-confirm-password" className="form-label">
              Confirm new password
            </label>
            <input
              id="profile-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="input-field"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Update password
          </button>
        </div>
      </form>

      <p className="mt-4 text-[11px] text-slate-400">
        Password changes are audited with your account and the time of the request.
      </p>
    </section>
  );
}
