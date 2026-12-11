import { Compass, Home } from 'lucide-react';
import { Link } from 'react-router-dom';

/** 404 — unknown path inside an authenticated session. */
export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <Compass className="h-7 w-7" aria-hidden="true" />
        </div>

        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
          Error 404
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Page not found</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          The page you asked for is not part of this workspace. It may have moved, or the link may
          belong to a module your organization has not enabled.
        </p>

        <div className="mt-7 flex justify-center">
          <Link to="/" className="btn-primary">
            <Home className="h-4 w-4" aria-hidden="true" />
            Go to dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
