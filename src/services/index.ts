import { resolveDataProviderMode } from "../config/dataProvider";
import type { DataProviderMode } from "../config/dataProvider";
import { MockAccountService } from "./accountService";
import type { IAccountService } from "./accountService";
import { MockAccountAdjustmentService } from "./adjustmentService";
import type { IAccountAdjustmentService } from "./adjustmentService";
import { MockCategoryService } from "./categoryService";
import type { ICategoryService } from "./categoryService";
import { profileService } from "./profileService";
import type { IProfileService } from "./profileService";
import { SupabaseAccountService } from "./supabase/supabaseAccountService";
import { SupabaseAccountAdjustmentService } from "./supabase/supabaseAdjustmentService";
import { SupabaseCategoryService } from "./supabase/supabaseCategoryService";
import { SupabaseTransactionService } from "./supabase/supabaseTransactionService";
import { MockTransactionService } from "./transactionService";
import type { ITransactionService } from "./transactionService";

export interface AppServiceRegistry {
  mode: DataProviderMode;
  profileService: IProfileService;
  categoryService: ICategoryService;
  accountService: IAccountService;
  transactionService: ITransactionService;
  adjustmentService: IAccountAdjustmentService;
}

/**
 * Builds an isolated service registry for the specified provider mode.
 *
 * - "supabase": All core V1 services (profiles, categories, accounts, transactions,
 *   and adjustments/RPC) run against Supabase Cloud PostgreSQL with RLS.
 * - "mock": Offline in-memory mock services remain intact for offline development and Vitest.
 */
export function createServiceRegistry(
  mode: DataProviderMode = resolveDataProviderMode()
): AppServiceRegistry {
  if (mode === "supabase") {
    return {
      mode,
      profileService,
      categoryService: new SupabaseCategoryService(),
      accountService: new SupabaseAccountService(),
      transactionService: new SupabaseTransactionService(),
      adjustmentService: new SupabaseAccountAdjustmentService(),
    };
  }

  return {
    mode,
    profileService,
    categoryService: new MockCategoryService(),
    accountService: new MockAccountService(),
    transactionService: new MockTransactionService(),
    adjustmentService: new MockAccountAdjustmentService(),
  };
}

const registryCache = new Map<DataProviderMode, AppServiceRegistry>();

export function getServices(
  mode: DataProviderMode = resolveDataProviderMode()
): AppServiceRegistry {
  const existing = registryCache.get(mode);
  if (existing) {
    return existing;
  }

  const created = createServiceRegistry(mode);
  registryCache.set(mode, created);
  return created;
}
