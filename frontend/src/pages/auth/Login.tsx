import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertCircle,
  Building2,
  Eye,
  EyeOff,
  HeartPulse,
  Loader2,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { Navigate, useLocation } from 'react-router-dom';
import { LoadingState } from '@/components/LoadingState';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/utils/cn';
import { extractErrorMessage } from '@/utils/errors';

/**
 * Sign-in screen.
 *
 * The split panel is the only page a signed-out visitor ever sees, so it
 * carries the product identity. Auth state lives in AuthContext; this page
 * only collects credentials and routes to the role landing page.
 */

/** Mirror of the key in src/api/client.ts — used only to drop "not remembered". */
const TOKEN_STORAGE_KEY = 'merp.access_token';
const DEV_PASSWORD = 'DevPassw0rd!';

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email is required.')
    .email('Enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  remember: z.boolean(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

interface LoginLocationState {
  from?: string;
}

const DEV_ACCOUNTS = [
  { email: 'superadmin@mederp.dev', label: 'Platform super admin' },
  { email: 'orgadmin@mederp.dev', label: 'Organization admin' },
  { email: 'branchadmin@mederp.dev', label: 'Branch admin' },
  { email: 'doctor@mederp.dev', label: 'Doctor' },
] as const;

const FEATURES = [
  {
    icon: Stethoscope,
    title: 'One patient record',
    body: 'Appointments, consultations, laboratory results and prescriptions share a single timeline.',
  },
  {
    icon: Building2,
    title: 'Multi-branch by design',
    body: 'Switch branch scope without losing context — data stays inside the branches you own.',
  },
  {
    icon: ShieldCheck,
    title: 'Role-aware access',
    body: 'Granular permissions from the front desk to platform administration.',
  },
] as const;

export default function Login() {
  const { status, user, login } = useAuth();
  const location = useLocation();
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [redirectTo, setRedirectTo] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', remember: true },
  });

  const state = location.state as LoginLocationState | null;
  const requestedPath =
    state?.from && state.from.startsWith('/') && !state.from.startsWith('//') && state.from !== '/login'
      ? state.from
      : null;

  const destination = redirectTo ?? (user?.roles.includes('SUPER_ADMIN') ? '/admin' : '/branch');

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="w-full max-w-sm">
          <LoadingState label="Restoring session…" />
        </div>
      </div>
    );
  }

  if (status === 'authenticated') {
    return <Navigate to={destination} replace />;
  }

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setRedirectTo(requestedPath);

    try {
      await login(values.email, values.password);

      if (!values.remember) {
        // The transport mirrors the token into sessionStorage; dropping the
        // mirror keeps the session alive in memory only for this document.
        try {
          window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        } catch {
          // Storage unavailable — the in-memory token still works.
        }
      }
    } catch (error) {
      setRedirectTo(null);
      setFormError(extractErrorMessage(error, 'Sign-in failed. Check your credentials.'));
    }
  });

  const fillDevAccount = (email: string) => {
    setValue('email', email, { shouldValidate: true });
    setValue('password', DEV_PASSWORD, { shouldValidate: true });
    setValue('remember', true);
    setFormError(null);
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Brand panel */}
      <aside className="relative hidden w-[46%] max-w-[680px] flex-col justify-between overflow-hidden bg-navy-900 px-12 py-12 text-white lg:flex">
        <div
          className="pointer-events-none absolute -right-32 top-24 h-[28rem] w-[28rem] rounded-full bg-blue-600/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-emerald-500/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 shadow-lg shadow-blue-900/40">
            <HeartPulse className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-base font-semibold tracking-tight">MediCore ERP</p>
            <p className="text-[11px] uppercase tracking-[0.16em] text-slate-400">Hospital Suite</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            Every ward, every record, one system.
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">
            Clinical, pharmacy, inventory and finance operations for multi-branch hospitals —
            without stitching six tools together.
          </p>

          <ul className="mt-10 space-y-6">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="flex gap-3.5">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/5 ring-1 ring-inset ring-white/10">
                  <feature.icon className="h-[18px] w-[18px] text-blue-400" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-medium text-white">{feature.title}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-400">{feature.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[11px] text-slate-500">
          © {new Date().getFullYear()} MediCore ERP · Medical operations platform
        </p>
      </aside>

      {/* Form panel */}
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
              <HeartPulse className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">MediCore ERP</p>
              <p className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Hospital Suite</p>
            </div>
          </div>

          <div className="mb-6">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500">
              Use the work email your organization administrator issued.
            </p>
          </div>

          {formError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="email" className="form-label">
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                placeholder="you@hospital.example"
                aria-invalid={Boolean(errors.email)}
                className={cn('input-field', errors.email && 'border-red-300 focus:border-red-400')}
                {...register('email')}
              />
              {errors.email && (
                <p className="mt-1.5 text-xs text-red-600">{errors.email.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="password" className="form-label">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  aria-invalid={Boolean(errors.password)}
                  className={cn(
                    'input-field pr-11',
                    errors.password && 'border-red-300 focus:border-red-400',
                  )}
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute inset-y-0 right-2 flex items-center rounded px-1.5 text-slate-400 transition-colors hover:text-slate-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.password && (
                <p className="mt-1.5 text-xs text-red-600">{errors.password.message}</p>
              )}
            </div>

            <div className="flex items-center justify-between">
              <label htmlFor="remember" className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  id="remember"
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  {...register('remember')}
                />
                Keep me signed in for this session
              </label>
            </div>

            <button type="submit" className="btn-primary w-full" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isSubmitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="mt-4 text-xs text-slate-500">
            Access is scoped to your assigned branches. Need another branch or module? Contact your
            organization administrator.
          </p>

          {/* Dev-only credential hints */}
          <section
            aria-label="Development credentials"
            className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white p-4"
          >
            <div className="mb-3">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
                Dev profile only
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Seeded accounts share the password{' '}
                <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-700">
                  {DEV_PASSWORD}
                </code>
                . They exist only when the backend runs with the dev profile.
              </p>
            </div>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {DEV_ACCOUNTS.map((account) => (
                <li key={account.email}>
                  <button
                    type="button"
                    onClick={() => fillDevAccount(account.email)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/60"
                  >
                    <span className="block truncate text-[11px] font-medium text-slate-700">
                      {account.email}
                    </span>
                    <span className="block truncate text-[10px] text-slate-500">{account.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}
