import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { evaluateProtectedAccess } from "../../context/authHelpers";
import { useAuth } from "../../context/useAuth";

function AuthLoadingScreen() {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-slate-50 px-4">
      <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 shadow-xs">
        <Loader2 className="h-4 w-4 animate-spin text-slate-500" strokeWidth={1.75} />
        <span>Memeriksa sesi pengguna...</span>
      </div>
    </div>
  );
}

export function ProtectedRoute({ children }: { children?: ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  const decision = evaluateProtectedAccess({
    isLoading,
    isAuthenticated,
    mode: "protected",
  });

  if (decision === "loading") {
    return <AuthLoadingScreen />;
  }

  if (decision === "redirect") {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children ? <>{children}</> : <Outlet />;
}

export function GuestRoute({ children }: { children?: ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();

  const decision = evaluateProtectedAccess({
    isLoading,
    isAuthenticated,
    mode: "guest-only",
  });

  if (decision === "loading") {
    return <AuthLoadingScreen />;
  }

  if (decision === "redirect") {
    return <Navigate to="/app/dashboard" replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}
