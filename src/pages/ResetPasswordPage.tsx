import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
} from "lucide-react";
import { BrandMark } from "../components/ui/BrandMark";
import { Button } from "../components/ui/Button";
import { evaluateRecoveryPageState, extractAuthUrlError } from "../context/authHelpers";
import { useAuth } from "../context/useAuth";

interface ResetFormErrors {
  password?: string;
  confirmPassword?: string;
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const {
    session,
    user,
    isLoading,
    isAuthenticated,
    isPasswordRecovery,
    authMode,
    updatePassword,
    signOut,
  } = useAuth();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errors, setErrors] = useState<ResetFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const urlError =
    typeof window !== "undefined"
      ? extractAuthUrlError(window.location.search, window.location.hash)
      : null;

  const pageState = evaluateRecoveryPageState({
    isLoading,
    hasSession: Boolean(session || user),
    isPasswordRecovery,
    authMode,
    urlError,
  });

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    const nextErrors: ResetFormErrors = {};
    if (newPassword.length < 6) {
      nextErrors.password = "Kata sandi baru minimal 6 karakter.";
    }
    if (confirmPassword !== newPassword) {
      nextErrors.confirmPassword = "Konfirmasi kata sandi tidak cocok.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      const result = await updatePassword(newPassword);
      if (result.error) {
        setSubmitError(result.error);
        return;
      }
      setNewPassword("");
      setConfirmPassword("");
      setSuccessMessage(
        result.message ??
          "Kata sandi baru berhasil disimpan. Silakan kembali ke halaman masuk."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReturnToLogin = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-slate-50 flex flex-col items-center justify-center px-4 py-10 sm:px-6 sm:py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-between gap-3">
          <BrandMark size="md" showTagline />
          <Link
            to="/login"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
            Ke halaman masuk
          </Link>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 sm:p-8 shadow-xs">
          {pageState === "loading" ? (
            <div className="flex items-center justify-center gap-2.5 py-8 text-sm text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-slate-500" strokeWidth={1.75} />
              <span>Memverifikasi tautan pemulihan kata sandi...</span>
            </div>
          ) : pageState === "expired_or_missing" && !successMessage ? (
            <div className="space-y-5">
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                  Tautan reset tidak valid
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Sesi pemulihan kata sandi tidak ditemukan atau tautan sudah kedaluwarsa.
                </p>
              </div>

              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                <span>
                  {urlError ??
                    "Tautan atur ulang kata sandi hanya berlaku satu kali dan memiliki batas waktu. Silakan minta tautan baru dari halaman masuk."}
                </span>
              </div>

              <Button
                type="button"
                variant="primary"
                className="w-full h-10"
                onClick={() => navigate("/login", { replace: true })}
              >
                <span>Kembali ke halaman masuk</span>
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
              </Button>
            </div>
          ) : successMessage ? (
            <div className="space-y-5">
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                  Kata sandi diperbarui
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Kata sandi akun Anda telah diperbarui dengan aman.
                </p>
              </div>

              <div
                role="status"
                className="flex items-start gap-2.5 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-800"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                  strokeWidth={1.75}
                />
                <span>{successMessage}</span>
              </div>

              <div className="space-y-2.5">
                <Button
                  type="button"
                  variant="primary"
                  className="w-full h-10"
                  onClick={() => {
                    void handleReturnToLogin();
                  }}
                >
                  <span>Kembali ke halaman masuk</span>
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                </Button>

                {isAuthenticated ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full h-10"
                    onClick={() => navigate("/app/dashboard", { replace: true })}
                  >
                    Lanjut ke dasbor
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <div className="mb-6">
                <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                  Buat kata sandi baru
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  {user?.email
                    ? `Mengatur ulang kata sandi untuk akun ${user.email}.`
                    : "Masukkan kata sandi baru yang kuat minimal 6 karakter."}
                </p>
              </div>

              {submitError ? (
                <div
                  role="alert"
                  className="mb-5 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                  <span>{submitError}</span>
                </div>
              ) : null}

              <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
                <div>
                  <label htmlFor="reset-password" className="block text-xs font-medium text-slate-700 mb-1">
                    Kata sandi baru
                  </label>
                  <div className="relative">
                    <input
                      id="reset-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        setSubmitError(null);
                      }}
                      placeholder="Minimal 6 karakter"
                      className="w-full rounded-md border border-slate-300 bg-white py-2 pl-3 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                      ) : (
                        <Eye className="h-4 w-4" strokeWidth={1.75} />
                      )}
                    </button>
                  </div>
                  {errors.password ? (
                    <p className="mt-1 text-xs text-red-600">{errors.password}</p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor="reset-confirm" className="block text-xs font-medium text-slate-700 mb-1">
                    Konfirmasi kata sandi baru
                  </label>
                  <div className="relative">
                    <input
                      id="reset-confirm"
                      type={showConfirm ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        setSubmitError(null);
                      }}
                      placeholder="Ulangi kata sandi baru"
                      className="w-full rounded-md border border-slate-300 bg-white py-2 pl-3 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((prev) => !prev)}
                      aria-label={
                        showConfirm
                          ? "Sembunyikan konfirmasi kata sandi"
                          : "Tampilkan konfirmasi kata sandi"
                      }
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                    >
                      {showConfirm ? (
                        <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                      ) : (
                        <Eye className="h-4 w-4" strokeWidth={1.75} />
                      )}
                    </button>
                  </div>
                  {errors.confirmPassword ? (
                    <p className="mt-1 text-xs text-red-600">{errors.confirmPassword}</p>
                  ) : null}
                </div>

                <Button type="submit" variant="primary" className="w-full h-10" disabled={isSubmitting}>
                  <span>{isSubmitting ? "Menyimpan..." : "Simpan kata sandi baru"}</span>
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                </Button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
