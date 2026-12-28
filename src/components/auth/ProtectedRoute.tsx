import { Navigate, useLocation } from 'react-router-dom';
import { PageLoader } from '@/components/PageLoader';
import { useAuth } from '@/contexts/AuthContext';

type AppRole = 'admin' | 'student';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRole?: AppRole;
}

export const ProtectedRoute = ({ children, requiredRole }: ProtectedRouteProps) => {
  const { user, userRole, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <PageLoader />;
  }

  if (!user) {
    // Redirect to appropriate login based on required role
    // There is no generic /auth page; students log in per exam, so send them home
    const loginPath = requiredRole === 'admin' ? '/admin/login' : '/';
    return <Navigate to={loginPath} state={{ from: location }} replace />;
  }

  if (requiredRole && userRole !== requiredRole) {
    // User is logged in but doesn't have the required role
    if (requiredRole === 'admin') {
      return <Navigate to="/admin/login" replace />;
    }
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
};
