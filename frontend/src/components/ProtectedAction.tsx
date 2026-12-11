import type { ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';

export interface ProtectedActionProps {
  permission?: string;
  role?: string;
  children: ReactNode;
  fallback?: ReactNode;
}

/**
 * Renders `children` only when the current session satisfies every supplied
 * guard. With no guard the subtree always renders, so the component is safe
 * to wrap around anything.
 */
export function ProtectedAction({
  permission,
  role,
  children,
  fallback = null,
}: ProtectedActionProps) {
  const { hasPermission, hasRole } = useAuth();

  const allowed = (!permission || hasPermission(permission)) && (!role || hasRole(role));

  if (!allowed) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}

export default ProtectedAction;
