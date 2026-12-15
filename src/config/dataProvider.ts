export type DataProviderMode = "mock" | "supabase";

/**
 * Resolves the active data/auth provider mode from VITE_DATA_PROVIDER.
 * Defaults to "mock" when unset so offline prototypes and unit tests
 * continue to run without requiring live Supabase credentials.
 */
export function resolveDataProviderMode(...args: [rawMode?: string]): DataProviderMode {
  const rawMode = args.length > 0 ? args[0] : import.meta.env.VITE_DATA_PROVIDER;
  const normalized = rawMode?.trim().toLowerCase() ?? "";

  if (!normalized || normalized === "mock") {
    return "mock";
  }

  if (normalized === "supabase") {
    return "supabase";
  }

  throw new Error(
    `Nilai VITE_DATA_PROVIDER tidak valid ("${rawMode}"). Gunakan "mock" atau "supabase".`
  );
}
