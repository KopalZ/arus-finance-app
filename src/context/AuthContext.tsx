import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { resolveDataProviderMode } from "../config/dataProvider";
import { DEFAULT_USER_PROFILE } from "../data/mockData";
import { getSupabaseClient } from "../lib/supabase";
import { profileService } from "../services/profileService";
import { buildMockAuthUser, mapAuthErrorMessage } from "./authHelpers";
import { AuthContext } from "./useAuth";
import type {
  AuthContextValue,
  PasswordResetRequestResult,
  SignInResult,
  SignUpResult,
  UpdateEmailResult,
  UpdatePasswordResult,
  UpdateProfileNameResult,
} from "./useAuth";

export function AuthProvider({ children }: { children: ReactNode }) {
  const authMode = useMemo(() => resolveDataProviderMode(), []);

  const [session, setSession] = useState<Session | null>(null);
  const [mockUser, setMockUser] = useState<User | null>(() =>
    authMode === "mock"
      ? buildMockAuthUser(DEFAULT_USER_PROFILE.fullName, DEFAULT_USER_PROFILE.email)
      : null
  );
  const [profileName, setProfileName] = useState<string | null>(() =>
    authMode === "mock" ? DEFAULT_USER_PROFILE.fullName : null
  );
  const [isLoading, setIsLoading] = useState<boolean>(authMode === "supabase");
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return (
      window.location.hash.includes("type=recovery") ||
      window.location.search.includes("type=recovery")
    );
  });

  const user: User | null = authMode === "supabase" ? session?.user ?? null : mockUser;
  const isAuthenticated = Boolean(user);

  // 1. Initialize & subscribe to Supabase Auth session in supabase mode
  useEffect(() => {
    if (authMode !== "supabase") {
      return;
    }

    let active = true;
    const client = getSupabaseClient();

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
      } else if (event === "SIGNED_OUT") {
        setIsPasswordRecovery(false);
      }
      if (!nextSession?.user) {
        setProfileName(null);
      }
      setIsLoading(false);
    });

    void client.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session ?? null);
        setIsLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setSession(null);
        setIsLoading(false);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [authMode]);

  // 2. Fetch canonical public.profiles.full_name asynchronously outside onAuthStateChange
  useEffect(() => {
    if (authMode !== "supabase" || !user?.id) {
      return;
    }

    let active = true;

    async function loadProfileName(targetUser: User) {
      try {
        const savedName = await profileService.getProfileName(targetUser.id);
        if (!active) return;
        if (savedName !== null) {
          setProfileName(savedName);
          return;
        }
      } catch {
        // Fall back cleanly to auth metadata when profile row is unavailable.
      }

      if (!active) return;
      const metaFullName = targetUser.user_metadata?.full_name;
      setProfileName(
        typeof metaFullName === "string" && metaFullName.trim().length >= 2
          ? metaFullName.trim()
          : null
      );
    }

    void loadProfileName(user);
    return () => {
      active = false;
    };
  }, [authMode, user]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      const trimmedEmail = email.trim();

      if (authMode === "mock") {
        const currentName =
          profileName?.trim() || DEFAULT_USER_PROFILE.fullName;
        setMockUser(buildMockAuthUser(currentName, trimmedEmail));
        setProfileName(currentName);
        return { error: null };
      }

      const client = getSupabaseClient();
      const { data, error } = await client.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error) {
        return { error: mapAuthErrorMessage(error.message) };
      }

      if (data.session) {
        setSession(data.session);
      }

      return { error: null };
    },
    [authMode, profileName]
  );

  const signUp = useCallback(
    async (fullName: string, email: string, password: string): Promise<SignUpResult> => {
      const trimmedName = fullName.trim();
      const trimmedEmail = email.trim();

      if (trimmedName.length < 2) {
        return {
          error: "Nama lengkap minimal 2 karakter.",
          needsEmailConfirmation: false,
        };
      }

      if (authMode === "mock") {
        setMockUser(buildMockAuthUser(trimmedName, trimmedEmail));
        setProfileName(trimmedName);
        return {
          error: null,
          needsEmailConfirmation: false,
        };
      }

      const client = getSupabaseClient();
      const redirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/login` : undefined;

      const { data, error } = await client.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: {
            full_name: trimmedName,
          },
          emailRedirectTo: redirectTo,
        },
      });

      if (error) {
        return {
          error: mapAuthErrorMessage(error.message),
          needsEmailConfirmation: false,
        };
      }

      // Supabase returns empty identities array when email already exists and confirmation is on
      if (
        data.user &&
        Array.isArray(data.user.identities) &&
        data.user.identities.length === 0
      ) {
        return {
          error: "Alamat email ini sudah terdaftar. Silakan masuk atau periksa email verifikasi Anda.",
          needsEmailConfirmation: false,
        };
      }

      if (data.session) {
        setSession(data.session);
        setProfileName(trimmedName);
        return {
          error: null,
          needsEmailConfirmation: false,
        };
      }

      return {
        error: null,
        needsEmailConfirmation: true,
        message:
          "Pendaftaran berhasil. Kami telah mengirimkan tautan verifikasi ke email Anda—silakan cek kotak masuk atau folder spam lalu masuk setelah mengonfirmasi.",
      };
    },
    [authMode]
  );

  const signOut = useCallback(async (): Promise<void> => {
    if (authMode === "mock") {
      setMockUser(null);
      setProfileName(null);
      return;
    }

    const client = getSupabaseClient();
    try {
      await client.auth.signOut();
    } finally {
      setSession(null);
      setProfileName(null);
      setIsPasswordRecovery(false);
    }
  }, [authMode]);

  const updateProfileName = useCallback(
    async (fullName: string): Promise<UpdateProfileNameResult> => {
      const trimmed = fullName.trim();
      if (trimmed.length < 2) {
        return { error: "Nama lengkap minimal 2 karakter." };
      }

      if (authMode === "mock") {
        setProfileName(trimmed);
        setMockUser((prev) =>
          prev
            ? buildMockAuthUser(trimmed, prev.email ?? DEFAULT_USER_PROFILE.email)
            : prev
        );
        return { error: null, fullName: trimmed };
      }

      if (!user) {
        return { error: "Sesi pengguna tidak ditemukan. Silakan masuk kembali." };
      }

      try {
        const savedName = await profileService.updateFullName(user.id, trimmed);
        setProfileName(savedName);
        return { error: null, fullName: savedName };
      } catch (err) {
        return {
          error:
            err instanceof Error
              ? err.message
              : "Gagal memperbarui nama profil pengguna.",
        };
      }
    },
    [authMode, user]
  );

  const updateEmail = useCallback(
    async (newEmail: string): Promise<UpdateEmailResult> => {
      const trimmed = newEmail.trim();
      if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        return { error: "Masukkan alamat email baru yang valid." };
      }

      if (user?.email && user.email.toLowerCase() === trimmed.toLowerCase()) {
        return { error: "Alamat email baru sama dengan email Anda saat ini." };
      }

      if (authMode === "mock") {
        const currentName = profileName ?? DEFAULT_USER_PROFILE.fullName;
        setMockUser(buildMockAuthUser(currentName, trimmed));
        return {
          error: null,
          message: "Alamat email sesi simulasi diperbarui.",
        };
      }

      if (!user) {
        return { error: "Sesi pengguna tidak ditemukan. Silakan masuk kembali." };
      }

      const client = getSupabaseClient();
      const { data, error } = await client.auth.updateUser({
        email: trimmed,
      });

      if (error) {
        return { error: mapAuthErrorMessage(error.message) };
      }

      if (data.user) {
        setSession((prev) => (prev ? { ...prev, user: data.user } : prev));
      }

      const requiresConfirmation =
        Boolean(data.user?.new_email) ||
        data.user?.email?.toLowerCase() !== trimmed.toLowerCase();

      return {
        error: null,
        message: requiresConfirmation
          ? "Tautan konfirmasi perubahan email telah dikirim. Periksa kotak masuk email baru (dan email lama jika diminta) untuk menyelesaikan perubahan."
          : "Alamat email akun berhasil diperbarui.",
      };
    },
    [authMode, profileName, user]
  );

  const requestPasswordReset = useCallback(
    async (email: string): Promise<PasswordResetRequestResult> => {
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        return { error: "Masukkan alamat email yang valid." };
      }

      if (authMode === "mock") {
        return {
          error: null,
          message:
            "Simulasi lokal: permintaan reset kata sandi dicatat. Anda dapat menguji halaman /reset-password secara langsung.",
        };
      }

      const client = getSupabaseClient();
      const redirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/reset-password` : undefined;

      const { error } = await client.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo,
      });

      if (error) {
        return { error: mapAuthErrorMessage(error.message) };
      }

      return {
        error: null,
        message:
          "Jika alamat email terdaftar, tautan untuk mengatur ulang kata sandi telah dikirim. Silakan cek kotak masuk atau folder spam Anda.",
      };
    },
    [authMode]
  );

  const updatePassword = useCallback(
    async (newPassword: string): Promise<UpdatePasswordResult> => {
      if (newPassword.length < 6) {
        return { error: "Kata sandi baru minimal 6 karakter." };
      }

      if (authMode === "mock") {
        setIsPasswordRecovery(false);
        return {
          error: null,
          message: "Simulasi lokal: kata sandi berhasil diperbarui.",
        };
      }

      if (!session && !user) {
        return {
          error:
            "Sesi pemulihan tidak ditemukan atau tautan sudah kedaluwarsa. Silakan minta tautan reset baru.",
        };
      }

      const client = getSupabaseClient();
      const { error } = await client.auth.updateUser({ password: newPassword });

      if (error) {
        return { error: mapAuthErrorMessage(error.message) };
      }

      setIsPasswordRecovery(false);
      return {
        error: null,
        message: "Kata sandi Anda berhasil diperbarui.",
      };
    },
    [authMode, session, user]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profileName,
      isLoading,
      isAuthenticated,
      isPasswordRecovery,
      authMode,
      signIn,
      signUp,
      signOut,
      updateProfileName,
      updateEmail,
      requestPasswordReset,
      updatePassword,
    }),
    [
      session,
      user,
      profileName,
      isLoading,
      isAuthenticated,
      isPasswordRecovery,
      authMode,
      signIn,
      signUp,
      signOut,
      updateProfileName,
      updateEmail,
      requestPasswordReset,
      updatePassword,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
