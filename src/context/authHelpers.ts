import type { User } from "@supabase/supabase-js";
import type { DataProviderMode } from "../config/dataProvider";
import { DEFAULT_USER_PROFILE } from "../data/mockData";

export type RouteAccessDecision = "loading" | "allow" | "redirect";
export type RecoveryPageState = "loading" | "expired_or_missing" | "ready";

/**
 * Pure route access evaluator shared by ProtectedRoute, GuestRoute, and tests.
 */
export function evaluateProtectedAccess(params: {
  isLoading: boolean;
  isAuthenticated: boolean;
  mode: "protected" | "guest-only";
}): RouteAccessDecision {
  if (params.isLoading) {
    return "loading";
  }

  if (params.mode === "protected") {
    return params.isAuthenticated ? "allow" : "redirect";
  }

  return params.isAuthenticated ? "redirect" : "allow";
}

/**
 * Evaluates whether /reset-password has an active recovery/auth session or should
 * display an expired/invalid link state.
 */
export function evaluateRecoveryPageState(params: {
  isLoading: boolean;
  hasSession: boolean;
  isPasswordRecovery: boolean;
  authMode: DataProviderMode;
  urlError?: string | null;
}): RecoveryPageState {
  if (params.urlError) {
    return "expired_or_missing";
  }

  if (params.isLoading) {
    return "loading";
  }

  if (params.authMode === "mock") {
    return "ready";
  }

  return params.hasSession || params.isPasswordRecovery
    ? "ready"
    : "expired_or_missing";
}

/**
 * Extracts Supabase Auth error description/code from URL hash or query string if present.
 */
export function extractAuthUrlError(search: string, hash: string): string | null {
  const cleanSearch = search.startsWith("?") ? search.slice(1) : search;
  const cleanHash = hash.startsWith("#") ? hash.slice(1) : hash;

  const searchParams = new URLSearchParams(cleanSearch);
  const hashParams = new URLSearchParams(cleanHash);

  const errorCode =
    hashParams.get("error_code") ??
    searchParams.get("error_code") ??
    hashParams.get("error") ??
    searchParams.get("error");

  if (!errorCode) {
    return null;
  }

  const normalized = errorCode.toLowerCase();
  if (normalized.includes("expired") || normalized.includes("access_denied")) {
    return "Tautan atur ulang kata sandi sudah kedaluwarsa atau tidak valid. Silakan minta tautan baru.";
  }

  return (
    hashParams.get("error_description") ??
    searchParams.get("error_description") ??
    "Tautan pemulihan tidak valid. Silakan minta tautan reset kata sandi baru."
  );
}

/**
 * Maps Supabase Auth error messages into clear Indonesian messages for the UI.
 */
export function mapAuthErrorMessage(rawMessage: string): string {
  const normalized = rawMessage.trim().toLowerCase();

  if (normalized.includes("invalid login credentials")) {
    return "Email atau kata sandi tidak sesuai.";
  }
  if (normalized.includes("email not confirmed")) {
    return "Email Anda belum dikonfirmasi. Silakan cek kotak masuk atau folder spam email Anda.";
  }
  if (normalized.includes("user already registered") || normalized.includes("already been registered")) {
    return "Alamat email ini sudah terdaftar. Silakan masuk atau gunakan email lain.";
  }
  if (normalized.includes("new password should be different")) {
    return "Kata sandi baru harus berbeda dari kata sandi Anda saat ini.";
  }
  if (normalized.includes("password should be at least") || normalized.includes("weak_password")) {
    return "Kata sandi minimal 6 karakter dan memenuhi kebijakan keamanan.";
  }
  if (normalized.includes("unable to validate email address") || normalized.includes("invalid email")) {
    return "Format alamat email tidak valid.";
  }
  if (normalized.includes("rate limit") || normalized.includes("too many requests") || normalized.includes("security purposes")) {
    return "Terlalu banyak percobaan dalam waktu singkat. Silakan tunggu beberapa saat lalu coba lagi.";
  }
  if (normalized.includes("same email") || normalized.includes("different from the old email")) {
    return "Alamat email baru harus berbeda dari email saat ini.";
  }
  if (
    normalized.includes("otp_expired") ||
    normalized.includes("invalid flow state") ||
    normalized.includes("expired")
  ) {
    return "Tautan atau sesi pemulihan kata sandi sudah kedaluwarsa. Silakan minta tautan baru.";
  }
  if (normalized.includes("email address") && normalized.includes("invalid")) {
    return "Alamat email baru tidak valid.";
  }

  return rawMessage || "Terjadi kesalahan autentikasi. Silakan coba lagi.";
}

/**
 * Builds a minimal mock Supabase User representation for offline mock mode.
 */
export function buildMockAuthUser(fullName: string, email: string): User {
  const trimmedName = fullName.trim();
  const trimmedEmail = email.trim();

  return {
    id: DEFAULT_USER_PROFILE.id,
    email: trimmedEmail,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {
      full_name: trimmedName,
    },
    created_at: DEFAULT_USER_PROFILE.createdAt,
  };
}

/**
 * Resolves display name cleanly without inventing fake names across accounts.
 */
export function resolveDisplayUserName(params: {
  profileName: string | null;
  user: User | null;
}): string {
  const fromProfile = params.profileName?.trim();
  if (fromProfile) return fromProfile;

  const metaName = params.user?.user_metadata?.full_name;
  if (typeof metaName === "string" && metaName.trim().length > 0) {
    return metaName.trim();
  }

  const emailPrefix = params.user?.email?.split("@")[0]?.trim();
  if (emailPrefix) return emailPrefix;

  return "Pengguna Arus";
}
