import type { User } from "@supabase/supabase-js";
import { DEFAULT_USER_PROFILE } from "../data/mockData";

export type RouteAccessDecision = "loading" | "allow" | "redirect";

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
