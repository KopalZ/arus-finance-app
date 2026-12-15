import { createContext, useContext } from "react";
import type { Session, User } from "@supabase/supabase-js";
import type { DataProviderMode } from "../config/dataProvider";

export interface SignInResult {
  error: string | null;
}

export interface SignUpResult {
  error: string | null;
  needsEmailConfirmation: boolean;
  message?: string;
}

export interface UpdateProfileNameResult {
  error: string | null;
  fullName?: string;
}

export interface UpdateEmailResult {
  error: string | null;
  message?: string;
}

export interface PasswordResetRequestResult {
  error: string | null;
  message?: string;
}

export interface UpdatePasswordResult {
  error: string | null;
  message?: string;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profileName: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isPasswordRecovery: boolean;
  authMode: DataProviderMode;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signUp: (fullName: string, email: string, password: string) => Promise<SignUpResult>;
  signOut: () => Promise<void>;
  updateProfileName: (fullName: string) => Promise<UpdateProfileNameResult>;
  updateEmail: (newEmail: string) => Promise<UpdateEmailResult>;
  requestPasswordReset: (email: string) => Promise<PasswordResetRequestResult>;
  updatePassword: (newPassword: string) => Promise<UpdatePasswordResult>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
