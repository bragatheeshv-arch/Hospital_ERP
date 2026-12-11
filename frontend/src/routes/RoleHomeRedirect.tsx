import { Navigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { LoadingState } from '@/components/LoadingState';

/**
 * Landing route for `/`.
 *
 * Platform super admins open the central dashboard; every other role opens the
 * branch dashboard and picks up their branch scope from AuthContext.
 */
export function RoleHomeRedirect() {
  const { status, hasRole } = useAuth();

  if (status === 'loading') {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="w-full max-w-sm">
          <LoadingState label="Opening your workspace…" />
        </div>
      </div>
    );
  }

  return <Navigate to={hasRole('SUPER_ADMIN') ? '/admin' : '/branch'} replace />;
}
