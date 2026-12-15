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
  Info,
} from "lucide-react";
import { BrandMark } from "../components/ui/BrandMark";
import { Button } from "../components/ui/Button";
import { BRAND } from "../config/brand";
import { useAuth } from "../context/useAuth";

interface RegisterErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  acceptedTerms?: string;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const { signUp, authMode } = useAuth();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmationNotice, setConfirmationNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<RegisterErrors>({});

  const validate = (): boolean => {
    const next: RegisterErrors = {};

    if (!fullName.trim() || fullName.trim().length < 2) {
      next.fullName = "Nama lengkap minimal 2 karakter.";
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      next.email = "Masukkan alamat email yang valid.";
    }
    if (password.length < 6) {
      next.password = "Kata sandi minimal 6 karakter.";
    }
    if (confirmPassword !== password) {
      next.confirmPassword = "Konfirmasi kata sandi tidak cocok.";
    }
    if (!acceptedTerms) {
      next.acceptedTerms =
        authMode === "supabase"
          ? "Anda harus menyetujui ketentuan penggunaan akun untuk melanjutkan."
          : "Anda harus menyetujui ketentuan prototipe untuk melanjutkan.";
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);
    setConfirmationNotice(null);

    if (!validate()) return;

    setIsSubmitting(true);
    try {
      const result = await signUp(fullName, email, password);
      if (result.error) {
        setSubmitError(result.error);
        return;
      }

      if (result.needsEmailConfirmation) {
        setPassword("");
        setConfirmPassword("");
        setConfirmationNotice(
          result.message ||
            "Pendaftaran berhasil. Silakan periksa email Anda untuk mengonfirmasi akun sebelum masuk."
        );
        return;
      }

      navigate("/app/dashboard", { replace: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center px-4 py-12 sm:px-6">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-between">
          <BrandMark size="md" showTagline />
          <Link
            to="/login"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
            Kembali ke masuk
          </Link>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-6 sm:p-8 shadow-xs">
          <div className="mb-6">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Buat akun {BRAND.name}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Siapkan ruang kerja keuangan pribadi untuk mencatat transaksi dan memantau laporan bulanan.
            </p>
          </div>

          {authMode === "mock" ? (
            <div className="mb-5 flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" strokeWidth={1.75} />
              <span>
                Prototipe lokal: pendaftaran divalidasi di sisi klien dan membuka ruang kerja memori sesi tanpa membuat akun database.
              </span>
            </div>
          ) : null}

          {submitError ? (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
              <span>{submitError}</span>
            </div>
          ) : null}

          {confirmationNotice ? (
            <div
              role="status"
              className="mb-5 space-y-3 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-800"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                  strokeWidth={1.75}
                />
                <span>{confirmationNotice}</span>
              </div>
              <div className="pl-6">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1 font-medium text-emerald-900 underline hover:text-emerald-700"
                >
                  Ke halaman masuk
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </Link>
              </div>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nama lengkap
              </label>
              <input
                id="reg-name"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  setSubmitError(null);
                }}
                placeholder="Nama lengkap Anda"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
              {errors.fullName ? (
                <p className="mt-1 text-xs text-red-600">{errors.fullName}</p>
              ) : null}
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 mb-1">
                Alamat email
              </label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setSubmitError(null);
                }}
                placeholder="nama@contoh.id"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
              {errors.email ? (
                <p className="mt-1 text-xs text-red-600">{errors.email}</p>
              ) : null}
            </div>

            <div>
              <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 mb-1">
                Kata sandi
              </label>
              <div className="relative">
                <input
                  id="reg-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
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
              <label htmlFor="reg-confirm" className="block text-xs font-medium text-slate-700 mb-1">
                Konfirmasi kata sandi
              </label>
              <div className="relative">
                <input
                  id="reg-confirm"
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setSubmitError(null);
                  }}
                  placeholder="Ulangi kata sandi"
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

            <div>
              <label className="inline-flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span>
                  {authMode === "supabase"
                    ? "Saya menyetujui pembuatan akun Arus dan memahami bahwa data akun dikelola secara privat per pengguna."
                    : "Saya menyetujui ketentuan prototipe ini dan memahami bahwa sesi ini hanya menggunakan data simulasi lokal."}
                </span>
              </label>
              {errors.acceptedTerms ? (
                <p className="mt-1 text-xs text-red-600">{errors.acceptedTerms}</p>
              ) : null}
            </div>

            <Button type="submit" variant="primary" className="w-full h-10" disabled={isSubmitting}>
              <span>
                {isSubmitting
                  ? "Mendaftarkan akun..."
                  : authMode === "supabase"
                    ? "Daftar akun"
                    : "Buka ruang kerja"}
              </span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
            </Button>
          </form>

          <p className="mt-6 border-t border-slate-200 pt-5 text-center text-xs text-slate-600">
            Sudah punya akun?{" "}
            <Link to="/login" className="font-medium text-slate-900 hover:underline">
              Masuk
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
