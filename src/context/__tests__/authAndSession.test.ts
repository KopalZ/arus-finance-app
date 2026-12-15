import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { GuestRoute, ProtectedRoute } from "../../components/auth/ProtectedRoute";
import { resolveDataProviderMode } from "../../config/dataProvider";
import { INITIAL_MOCK_ACCOUNTS, INITIAL_MOCK_CATEGORIES, INITIAL_MOCK_TRANSACTIONS } from "../../data/mockData";
import {
  evaluateProtectedAccess,
  mapAuthErrorMessage,
  resolveDisplayUserName,
} from "../authHelpers";
import {
  buildActiveOwnerKey,
  buildUserProfileFromAuth,
  selectAlignedLedgerSlice,
} from "../sessionHelpers";
import type { LedgerSessionSlice } from "../sessionHelpers";
import { AuthContext } from "../useAuth";
import type { AuthContextValue } from "../useAuth";

function createFakeAuthUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-uuid-a",
    email: "user.a@contoh.id",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: { full_name: "Pengguna A" },
    created_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function createAuthContextValue(
  overrides: Partial<AuthContextValue> = {}
): AuthContextValue {
  const user = overrides.user === undefined ? null : overrides.user;
  return {
    session: null,
    user,
    profileName: null,
    isLoading: false,
    isAuthenticated: Boolean(user),
    authMode: "supabase",
    signIn: vi.fn(async () => ({ error: null })),
    signUp: vi.fn(async () => ({ error: null, needsEmailConfirmation: false })),
    signOut: vi.fn(async () => {}),
    updateProfileName: vi.fn(async () => ({ error: null })),
    updateEmail: vi.fn(async () => ({ error: null })),
    ...overrides,
  };
}

function renderWithRouter(
  initialPath: string,
  authValue: AuthContextValue
): string {
  return renderToStaticMarkup(
    createElement(
      AuthContext.Provider,
      { value: authValue },
      createElement(
        MemoryRouter,
        { initialEntries: [initialPath] },
        createElement(
          Routes,
          null,
          createElement(
            Route,
            { element: createElement(GuestRoute) },
            createElement(Route, {
              path: "/login",
              element: createElement("div", null, "HALAMAN_LOGIN"),
            }),
            createElement(Route, {
              path: "/register",
              element: createElement("div", null, "HALAMAN_REGISTER"),
            })
          ),
          createElement(
            Route,
            { element: createElement(ProtectedRoute) },
            createElement(Route, {
              path: "/app/dashboard",
              element: createElement("div", null, "HALAMAN_DASHBOARD_RAHASIA"),
            })
          )
        )
      )
    )
  );
}

describe("Data Provider Mode & Auth Helpers", () => {
  it("resolves VITE_DATA_PROVIDER safely with mock fallback and rejects invalid values", () => {
    expect(resolveDataProviderMode(undefined)).toBe("mock");
    expect(resolveDataProviderMode("")).toBe("mock");
    expect(resolveDataProviderMode("mock")).toBe("mock");
    expect(resolveDataProviderMode(" supabase ")).toBe("supabase");
    expect(() => resolveDataProviderMode("invalid-mode")).toThrow();
  });

  it("maps Supabase Auth error messages into clear Indonesian messages", () => {
    expect(mapAuthErrorMessage("Invalid login credentials")).toContain("Email atau kata sandi");
    expect(mapAuthErrorMessage("Email not confirmed")).toContain("belum dikonfirmasi");
    expect(mapAuthErrorMessage("User already registered")).toContain("sudah terdaftar");
    expect(mapAuthErrorMessage("For security purposes, you can only request this after 40 seconds")).toContain(
      "Terlalu banyak percobaan"
    );
  });
});

describe("ProtectedRoute & GuestRoute Guards", () => {
  it("evaluates route access decisions deterministically", () => {
    expect(
      evaluateProtectedAccess({ isLoading: true, isAuthenticated: false, mode: "protected" })
    ).toBe("loading");
    expect(
      evaluateProtectedAccess({ isLoading: false, isAuthenticated: false, mode: "protected" })
    ).toBe("redirect");
    expect(
      evaluateProtectedAccess({ isLoading: false, isAuthenticated: true, mode: "protected" })
    ).toBe("allow");
    expect(
      evaluateProtectedAccess({ isLoading: false, isAuthenticated: true, mode: "guest-only" })
    ).toBe("redirect");
    expect(
      evaluateProtectedAccess({ isLoading: false, isAuthenticated: false, mode: "guest-only" })
    ).toBe("allow");
  });

  it("redirects unauthenticated users away from /app/dashboard and protects content while loading", () => {
    const unauthHtml = renderWithRouter(
      "/app/dashboard",
      createAuthContextValue({ isAuthenticated: false, isLoading: false, user: null })
    );
    expect(unauthHtml).not.toContain("HALAMAN_DASHBOARD_RAHASIA");

    const loadingHtml = renderWithRouter(
      "/app/dashboard",
      createAuthContextValue({ isAuthenticated: false, isLoading: true, user: null })
    );
    expect(loadingHtml).toContain("Memeriksa sesi pengguna");
    expect(loadingHtml).not.toContain("HALAMAN_DASHBOARD_RAHASIA");

    const authUser = createFakeAuthUser();
    const authHtml = renderWithRouter(
      "/app/dashboard",
      createAuthContextValue({ isAuthenticated: true, isLoading: false, user: authUser })
    );
    expect(authHtml).toContain("HALAMAN_DASHBOARD_RAHASIA");
  });

  it("redirects authenticated users away from /login and /register", () => {
    const authUser = createFakeAuthUser();
    const loginWhenAuthed = renderWithRouter(
      "/login",
      createAuthContextValue({ isAuthenticated: true, isLoading: false, user: authUser })
    );
    expect(loginWhenAuthed).not.toContain("HALAMAN_LOGIN");

    const registerWhenGuest = renderWithRouter(
      "/register",
      createAuthContextValue({ isAuthenticated: false, isLoading: false, user: null })
    );
    expect(registerWhenGuest).toContain("HALAMAN_REGISTER");
  });
});

describe("Multi-User Session Isolation Helpers", () => {
  it("immediately hides cached User A ledger data upon SIGNED_OUT or switch to User B", () => {
    const userASlice: LedgerSessionSlice = {
      ownerKey: "supabase:user-a",
      accounts: INITIAL_MOCK_ACCOUNTS.slice(0, 2),
      categories: INITIAL_MOCK_CATEGORIES.slice(0, 2),
      transactions: INITIAL_MOCK_TRANSACTIONS.slice(0, 2),
      adjustments: [],
      isLoading: false,
      loadError: null,
    };

    const alignedA = selectAlignedLedgerSlice(userASlice, "supabase:user-a", false);
    expect(alignedA.accounts).toHaveLength(2);
    expect(alignedA.transactions).toHaveLength(2);
    expect(alignedA.isLoading).toBe(false);

    // 1. User A signs out -> activeOwnerKey becomes null immediately
    const signedOutKey = buildActiveOwnerKey({
      authMode: "supabase",
      authLoading: false,
      userId: null,
    });
    expect(signedOutKey).toBeNull();
    const afterSignOut = selectAlignedLedgerSlice(userASlice, signedOutKey, false);
    expect(afterSignOut.accounts).toEqual([]);
    expect(afterSignOut.categories).toEqual([]);
    expect(afterSignOut.transactions).toEqual([]);
    expect(afterSignOut.adjustments).toEqual([]);
    expect(afterSignOut.isLoading).toBe(false);

    // 2. User B signs in while slice still holds User A's stale data -> must NOT leak User A rows
    const userBKey = buildActiveOwnerKey({
      authMode: "supabase",
      authLoading: false,
      userId: "user-b",
    });
    const duringSwitch = selectAlignedLedgerSlice(userASlice, userBKey, false);
    expect(duringSwitch.accounts).toEqual([]);
    expect(duringSwitch.transactions).toEqual([]);
    expect(duringSwitch.isLoading).toBe(true);
  });

  it("sources UserProfile email and display name strictly from AuthContext user & profiles.full_name", () => {
    const signedOutProfile = buildUserProfileFromAuth({ user: null, profileName: "Sisa Lama" });
    expect(signedOutProfile.id).toBe("");
    expect(signedOutProfile.email).toBe("");
    expect(signedOutProfile.fullName).toBe("");

    const userB = createFakeAuthUser({
      id: "user-uuid-b",
      email: "budi.santoso@contoh.id",
      user_metadata: { full_name: "Meta Budi" },
    });

    const profileWithDbName = buildUserProfileFromAuth({
      user: userB,
      profileName: "Budi Santoso",
    });
    expect(profileWithDbName.id).toBe("user-uuid-b");
    expect(profileWithDbName.email).toBe("budi.santoso@contoh.id");
    expect(profileWithDbName.fullName).toBe("Budi Santoso");

    expect(
      resolveDisplayUserName({
        profileName: null,
        user: createFakeAuthUser({ email: "tanpa.nama@contoh.id", user_metadata: {} }),
      })
    ).toBe("tanpa.nama");
  });
});
