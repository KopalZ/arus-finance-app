import { useState } from "react";
import type { FormEvent } from "react";
import { CheckCircle2, Globe, Lock, Mail, Sun, User } from "lucide-react";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { BRAND } from "../config/brand";
import { PHASE_1_FEATURES } from "../config/features";
import { useAppState } from "../context/useAppState";
import { useAuth } from "../context/useAuth";

export function SettingsPage() {
  const { profile, emailConnections } = useAppState();
  const { user, profileName, authMode, updateProfileName, updateEmail } = useAuth();

  const [draftFullName, setDraftFullName] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameSavedNotice, setNameSavedNotice] = useState(false);
  const [isSavingName, setIsSavingName] = useState(false);

  const [newEmail, setNewEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [isSavingEmail, setIsSavingEmail] = useState(false);

  const hasConnectedEmail = emailConnections.some((conn) => conn.status === "connected");
  const currentCanonicalEmail = user?.email ?? profile.email;
  const fullNameValue =
    draftFullName ?? (authMode === "supabase" ? profileName ?? "" : profile.fullName);

  const handleNameSave = async (event: FormEvent) => {
    event.preventDefault();
    setNameSavedNotice(false);
    setNameError(null);

    if (fullNameValue.trim().length < 2) {
      setNameError("Nama lengkap minimal 2 karakter.");
      return;
    }

    setIsSavingName(true);
    try {
      const result = await updateProfileName(fullNameValue);
      if (result.error) {
        setNameError(result.error);
        return;
      }
      setDraftFullName(null);
      setNameSavedNotice(true);
    } finally {
      setIsSavingName(false);
    }
  };

  const handleEmailChange = async (event: FormEvent) => {
    event.preventDefault();
    setEmailNotice(null);
    setEmailError(null);

    const trimmed = newEmail.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError("Masukkan alamat email baru yang valid.");
      return;
    }

    setIsSavingEmail(true);
    try {
      const result = await updateEmail(trimmed);
      if (result.error) {
        setEmailError(result.error);
        return;
      }
      setNewEmail("");
      setEmailNotice(result.message ?? "Permintaan perubahan email berhasil diproses.");
    } finally {
      setIsSavingEmail(false);
    }
  };

  return (
    <div className="w-full min-w-0 max-w-3xl space-y-6">
      <p className="text-sm text-slate-600">
        Kelola profil akun, alamat email autentikasi, mata uang dasar, preferensi tampilan, serta status integrasi terencana.
      </p>

      <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
        {/* Profile full name (public.profiles.full_name) */}
        <section className="p-4 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600">
                <User className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Informasi profil</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {authMode === "supabase"
                    ? "Nama tampilan disimpan pada tabel profiles di akun Anda."
                    : "Profil tampilan lokal (sesi memori)."}
                </p>
              </div>
            </div>
            <Badge tone={authMode === "supabase" ? "emerald" : "neutral"}>
              {authMode === "supabase" ? "Supabase Auth" : BRAND.phaseLabel}
            </Badge>
          </div>

          <form onSubmit={handleNameSave} noValidate className="mt-5 space-y-4">
            <div>
              <label htmlFor="settings-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nama lengkap
              </label>
              <input
                id="settings-name"
                type="text"
                value={fullNameValue}
                onChange={(e) => {
                  setDraftFullName(e.target.value);
                  setNameSavedNotice(false);
                  setNameError(null);
                }}
                placeholder="Minimal 2 karakter"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            {nameError ? <p className="text-xs text-red-600">{nameError}</p> : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                {nameSavedNotice ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {authMode === "supabase"
                      ? "Nama profil berhasil diperbarui."
                      : "Nama profil diperbarui untuk sesi saat ini."}
                  </span>
                ) : null}
              </div>
              <Button type="submit" variant="primary" size="sm" disabled={isSavingName}>
                {isSavingName ? "Menyimpan..." : "Simpan nama"}
              </Button>
            </div>
          </form>
        </section>

        {/* Authentication email (auth.users.email via supabase.auth.updateUser) */}
        <section className="p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600">
              <Mail className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Alamat email akun</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {authMode === "supabase"
                  ? "Email autentikasi dikelola terpisah oleh Supabase Auth. Perubahan email memicu tautan verifikasi jika konfirmasi email aktif."
                  : "Email simulasi untuk sesi lokal."}
              </p>
            </div>
          </div>

          <form onSubmit={handleEmailChange} noValidate className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="settings-current-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email saat ini
                </label>
                <input
                  id="settings-current-email"
                  type="email"
                  value={currentCanonicalEmail}
                  readOnly
                  disabled
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
                />
              </div>
              <div>
                <label htmlFor="settings-new-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email baru
                </label>
                <input
                  id="settings-new-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => {
                    setNewEmail(e.target.value);
                    setEmailNotice(null);
                    setEmailError(null);
                  }}
                  placeholder="email.baru@contoh.id"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                />
              </div>
            </div>

            {emailError ? <p className="text-xs text-red-600">{emailError}</p> : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                {emailNotice ? (
                  <span className="inline-flex items-start gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span>{emailNotice}</span>
                  </span>
                ) : null}
              </div>
              <Button type="submit" variant="secondary" size="sm" disabled={isSavingEmail}>
                {isSavingEmail ? "Mengirim..." : "Ubah email"}
              </Button>
            </div>
          </form>
        </section>

        {/* Currency preference */}
        <section className="p-4 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600">
                <Globe className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Mata uang dasar</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Mata uang utama seluruh rekening, laporan, dan ekspor v1 (multi-currency ditunda).
                </p>
              </div>
            </div>

            <div className="sm:w-56">
              <select
                aria-label="Mata uang dasar"
                value={profile.baseCurrency}
                disabled
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
              >
                <option value="IDR">IDR — Rupiah Indonesia (Rp)</option>
              </select>
            </div>
          </div>
        </section>

        {/* Theme preference */}
        <section className="p-4 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600">
                <Sun className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">Preferensi tema</h2>
                  <Badge tone="neutral">Terang (Aktif)</Badge>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Tema terang aktif secara default. Mode tampilan tambahan belum tersedia pada tahap ini.
                </p>
              </div>
            </div>

            <div className="sm:w-56">
              <select
                aria-label="Preferensi tema"
                value="light"
                disabled
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
              >
                <option value="light">Terang (Aktif)</option>
              </select>
            </div>
          </div>
        </section>

        {/* Gmail integration */}
        <section className="p-4 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600">
                <Mail className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">Sinkronisasi Gmail</h2>
                  <Badge tone={hasConnectedEmail ? "emerald" : "amber"}>
                    {hasConnectedEmail ? "Terhubung" : "Belum terhubung"}
                  </Badge>
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  Ekstraksi transaksi otomatis dari email notifikasi bank dan dompet digital direncanakan di balik adapter backend serta pipeline pemrosesan terpisah, dengan dukungan banyak koneksi akun email per pengguna.
                </p>
                <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={1.75} />
                  <span>
                    Ketersediaan fitur dikendalikan oleh feature flag dan kebijakan otorisasi server-side. Peluncuran dimulai pada tahap External OAuth Testing (untuk akun uji resmi) sebelum diperluas ke pengguna eksternal setelah verifikasi OAuth Google dan syarat keamanan terpenuhi.
                  </span>
                </div>
              </div>
            </div>

            <div className="shrink-0">
              <Button
                variant="secondary"
                size="sm"
                disabled={!PHASE_1_FEATURES.gmailIntegrationEnabled}
                title="Integrasi OAuth Gmail dinonaktifkan oleh feature flag dan dijadwalkan pada fase integrasi berikutnya."
              >
                Hubungkan Gmail
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
