import type { User } from "@supabase/supabase-js";
import type { Account, AccountAdjustment } from "../types/account";
import type { Category, LedgerTransaction, UserProfile } from "../types/transaction";
import { resolveDisplayUserName } from "./authHelpers";

export interface LedgerSessionSlice {
  ownerKey: string | null;
  accounts: Account[];
  categories: Category[];
  transactions: LedgerTransaction[];
  adjustments: AccountAdjustment[];
  isLoading: boolean;
  loadError: string | null;
}

export const EMPTY_LEDGER_SLICE: LedgerSessionSlice = {
  ownerKey: null,
  accounts: [],
  categories: [],
  transactions: [],
  adjustments: [],
  isLoading: false,
  loadError: null,
};

export const EMPTY_USER_PROFILE: UserProfile = {
  id: "",
  fullName: "",
  email: "",
  baseCurrency: "IDR",
  createdAt: "",
  updatedAt: "",
};

/**
 * Computes an isolated session ownership key; returns null whenever no user is signed in
 * or auth is still resolving.
 */
export function buildActiveOwnerKey(params: {
  authMode: "mock" | "supabase";
  authLoading: boolean;
  userId: string | null | undefined;
}): string | null {
  if (params.authLoading || !params.userId) {
    return null;
  }
  return `${params.authMode}:${params.userId}`;
}

/**
 * Ensures any previously cached ledger slice for user A or signed-out state is
 * immediately hidden as soon as activeOwnerKey changes or clears.
 */
export function selectAlignedLedgerSlice(
  slice: LedgerSessionSlice,
  activeOwnerKey: string | null,
  authLoading: boolean
): Omit<LedgerSessionSlice, "ownerKey"> {
  if (authLoading) {
    return {
      accounts: [],
      categories: [],
      transactions: [],
      adjustments: [],
      isLoading: true,
      loadError: null,
    };
  }

  if (!activeOwnerKey || slice.ownerKey !== activeOwnerKey) {
    return {
      accounts: [],
      categories: [],
      transactions: [],
      adjustments: [],
      isLoading: activeOwnerKey !== null,
      loadError: null,
    };
  }

  return {
    accounts: slice.accounts,
    categories: slice.categories,
    transactions: slice.transactions,
    adjustments: slice.adjustments,
    isLoading: slice.isLoading,
    loadError: slice.loadError,
  };
}

/**
 * Builds the UI UserProfile strictly from the authenticated user and profiles.full_name.
 */
export function buildUserProfileFromAuth(params: {
  user: User | null;
  profileName: string | null;
}): UserProfile {
  if (!params.user) {
    return EMPTY_USER_PROFILE;
  }

  return {
    id: params.user.id,
    fullName: resolveDisplayUserName({
      profileName: params.profileName,
      user: params.user,
    }),
    email: params.user.email ?? "",
    baseCurrency: "IDR",
    createdAt: params.user.created_at ?? "",
    updatedAt: params.user.updated_at ?? params.user.created_at ?? "",
  };
}
