import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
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

interface LoginErrors {
  email?: string;
  password?: string;
}

interface RedirectLocationState {
  from?: {
    pathname?: string;
  };
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { signIn, requestPasswordReset, authMode } = useAuth();

  const [mode, setMode] = useState<"login" | "reset-request">("login");
  const [email, setEmail] = useState(() =>
    authMode === "mock" ? "raka.pratama@arus.id" : ""
  );
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<LoginErrors>({});

  const redirectTarget =
    (location.state as RedirectLocationState | null)?.from?.pathname || "/app/dashboard";

  const handleLoginSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    const nextErrors: LoginErrors = {};

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = "Masukkan alamat email yang valid.";
    }
    if (!password) {
      nextErrors.password = "Kata sandi wajib diisi.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      const result = await signIn(email, password);
      if (result.error) {
        setSubmitError(result.error);
        return;
      }
      navigate(redirectTarget, { replace: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetRequestSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);
    setResetSuccessMessage(null);

    const nextErrors: LoginErrors = {};
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = "Masukkan alamat email yang valid.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      const result = await requestPasswordReset(email);
      if (result.error) {
        setSubmitError(result.error);
        return;
      }
      setResetSuccessMessage(
        result.message ??
          "Tautan untuk mengatur ulang kata sandi telah dikirim ke email Anda."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchMode = (nextMode: "login" | "reset-request") => {
    setMode(nextMode);
    setErrors({});
    setSubmitError(null);
    setResetSuccessMessage(null);
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-slate-50 flex flex-col lg:grid lg:grid-cols-12">
      {/* Left architectural overview panel */}
      <div className="hidden lg:col-span-5 lg:flex lg:flex-col lg:justify-between border-r border-slate-200 bg-white p-10">
        <div>
          <BrandMark size="md" showTagline />
          <div className="mt-12 max-w-sm">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Pencatatan arus kas pribadi yang rapi dan terukur.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Catat pemasukan, pengeluaran, dan transfer antar rekening dengan saldo terhitung secara akurat.
            </p>
          </div>

          <ul className="mt-10 space-y-4 border-t border-slate-200 pt-8 text-sm text-slate-700">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} />
              <span>Kelola pemasukan, pengeluaran, dan transfer dalam mata uang IDR.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} />
              <span>Pantau arus kas bersih, rasio tabungan, dan saldo per rekening.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} />
              <span>Ekspor catatan transaksi terfilter ke format CSV kapan saja.</span>
            </li>
          </ul>
        </div>

        <div className="border-t border-slate-200 pt-6 text-xs text-slate-500">
          {BRAND.name} —{" "}
          {authMode === "supabase"
            ? "Terhubung ke Supabase Auth untuk sesi multi-pengguna."
            : `${BRAND.phaseLabel}. Prototipe frontend menggunakan data simulasi.`}
        </div>
      </div>

      {/* Right login / password reset request form */}
      <div className="flex min-w-0 flex-1 items-center justify-center px-4 py-10 sm:px-6 sm:py-12 lg:col-span-7">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <BrandMark size="md" showTagline />
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5 sm:p-8 shadow-xs">
            {mode === "login" ? (
              <>
                <div className="mb-6">
                  <h2 className="text-xl font-semibold tracking-tight text-slate-900">
                    Masuk ke {BRAND.name}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    {authMode === "supabase"
                      ? "Masukkan email dan kata sandi akun Anda untuk mengakses ruang kerja."
                      : "Gunakan formulir di bawah untuk membuka ruang kerja demo."}
                  </p>
                </div>

                {authMode === "mock" ? (
                  <div className="mb-5 flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" strokeWidth={1.75} />
                    <span>
                      Mode simulasi lokal aktif (VITE_DATA_PROVIDER=mock). Masukkan email dan kata sandi bebas untuk membuka ruang kerja demo.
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

                <form onSubmit={(e) => void handleLoginSubmit(e)} noValidate className="space-y-4">
                  <div>
                    <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1">
                      Alamat email
                    </label>
                    <input
                      id="login-email"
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
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label htmlFor="login-password" className="block text-xs font-medium text-slate-700">
                        Kata sandi
                      </label>
                      <button
                        type="button"
                        onClick={() => switchMode("reset-request")}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
                      >
                        Lupa kata sandi?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setSubmitError(null);
                        }}
                        placeholder={
                          authMode === "supabase" ? "Masukkan kata sandi" : "Masukkan kata sandi demo"
                        }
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

                  {authMode === "mock" ? (
                    <div className="flex items-center justify-between pt-1">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                        />
                        Ingat saya (simulasi)
                      </label>
                    </div>
                  ) : null}

                  <Button type="submit" variant="primary" className="w-full h-10" disabled={isSubmitting}>
                    <span>{isSubmitting ? "Memproses..." : "Masuk ke ruang kerja"}</span>
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                  </Button>
                </form>

                <p className="mt-6 border-t border-slate-200 pt-5 text-center text-xs text-slate-600">
                  Belum memiliki akun?{" "}
                  <Link to="/register" className="font-medium text-slate-900 hover:underline">
                    {authMode === "supabase" ? "Daftar akun baru" : "Daftar akun demo"}
                  </Link>
                </p>
              </>
            ) : (
              <>
                <div className="mb-6">
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Kembali ke masuk
                  </button>
                  <h2 className="text-xl font-semibold tracking-tight text-slate-900">
                    Atur ulang kata sandi
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Masukkan alamat email akun Anda untuk menerima tautan pemulihan kata sandi.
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

                {resetSuccessMessage ? (
                  <div
                    role="status"
                    className="mb-5 flex items-start gap-2.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                      strokeWidth={1.75}
                    />
                    <span>{resetSuccessMessage}</span>
                  </div>
                ) : null}

                <form
                  onSubmit={(e) => void handleResetRequestSubmit(e)}
                  noValidate
                  className="space-y-4"
                >
                  <div>
                    <label htmlFor="reset-email" className="block text-xs font-medium text-slate-700 mb-1">
                      Alamat email terdaftar
                    </label>
                    <input
                      id="reset-email"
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

                  <Button type="submit" variant="primary" className="w-full h-10" disabled={isSubmitting}>
                    <span>{isSubmitting ? "Mengirim tautan..." : "Kirim tautan reset"}</span>
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                  </Button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
