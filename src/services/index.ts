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
import { SupabaseCategoryService } from "./supabase/supabaseCategoryService";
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
 * In "supabase" mode at Stage 8, profiles, categories, and accounts target Supabase Cloud;
 * un-migrated services (transactions, adjustments) are initialized EMPTY ([])
 * rather than loading INITIAL_MOCK_* so synthetic mock IDs never collide
 * with real Supabase PostgreSQL UUIDs before Stages 9-10 migrate them.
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
      transactionService: new MockTransactionService([]),
      adjustmentService: new MockAccountAdjustmentService([]),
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
