import { useState } from "react";
import type { FormEvent } from "react";
import { CheckCircle2, Globe, Lock, Mail, Sun, User } from "lucide-react";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { BRAND } from "../config/brand";
import { PHASE_1_FEATURES } from "../config/features";
import { useAppState } from "../context/useAppState";

export function SettingsPage() {
  const { profile, emailConnections, updateProfile } = useAppState();
  const [fullName, setFullName] = useState(profile.fullName);
  const [email, setEmail] = useState(profile.email);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const hasConnectedEmail = emailConnections.some((conn) => conn.status === "connected");

  const handleProfileSave = (event: FormEvent) => {
    event.preventDefault();
    setSavedNotice(false);

    if (!fullName.trim()) {
      setProfileError("Nama lengkap tidak boleh kosong.");
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setProfileError("Masukkan alamat email yang valid.");
      return;
    }

    setProfileError(null);
    updateProfile({ fullName, email });
    setSavedNotice(true);
  };

  return (
    <div className="w-full min-w-0 max-w-3xl space-y-6">
      <p className="text-sm text-slate-600">
        Kelola profil sesi, mata uang dasar, preferensi tampilan, serta status integrasi terencana.
      </p>

      <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
        {/* Profile information */}
        <section className="p-4 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600">
                <User className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Informasi profil</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Profil tampilan lokal (sesi memori). Email autentikasi akan dikelola oleh Supabase Auth pada fase berikutnya.
                </p>
              </div>
            </div>
            <Badge tone="neutral">{BRAND.phaseLabel}</Badge>
          </div>

          <form onSubmit={handleProfileSave} noValidate className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="settings-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Nama lengkap
                </label>
                <input
                  id="settings-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setSavedNotice(false);
                  }}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                />
              </div>
              <div>
                <label htmlFor="settings-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Alamat email
                </label>
                <input
                  id="settings-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setSavedNotice(false);
                  }}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                />
              </div>
            </div>

            {profileError ? <p className="text-xs text-red-600">{profileError}</p> : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                {savedNotice ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Profil diperbarui untuk sesi saat ini.
                  </span>
                ) : null}
              </div>
              <Button type="submit" variant="primary" size="sm">
                Simpan profil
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
                title="Integrasi OAuth Gmail dinonaktifkan oleh feature flag pada tahap mock."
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
