import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';

/** 403 — authenticated, but the route's role/permission gate refused. */
export default function Unauthorized() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600 ring-8 ring-amber-50/60">
          <ShieldAlert className="h-7 w-7" aria-hidden="true" />
        </div>

        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
          Error 403
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Access denied</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          Your account does not carry the role or permission this area requires. If you need it,
          ask your organization administrator to review your access.
        </p>

        <div className="mt-7 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Link to="/" className="btn-primary">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
