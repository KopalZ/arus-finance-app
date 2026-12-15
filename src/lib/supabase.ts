import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface SupabaseConfig {
  url: string;
  publishableKey: string;
}

/**
 * Validates required frontend Supabase environment variables without ever
 * accepting or referencing a secret/service_role key.
 */
export function validateSupabaseEnv(
  rawUrl: string | undefined,
  rawPublishableKey: string | undefined
): SupabaseConfig {
  const url = rawUrl?.trim() ?? "";
  const publishableKey = rawPublishableKey?.trim() ?? "";

  const missing: string[] = [];
  if (!url) missing.push("VITE_SUPABASE_URL");
  if (!publishableKey) missing.push("VITE_SUPABASE_PUBLISHABLE_KEY");

  if (missing.length > 0) {
    throw new Error(
      `Konfigurasi Supabase belum lengkap. Environment variable berikut wajib diisi di .env.local: ${missing.join(", ")}. Gunakan Publishable Key (bukan Secret/service_role key).`
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error(
      "Nilai VITE_SUPABASE_URL tidak valid. Gunakan URL project Supabase yang lengkap (mis. https://<project-ref>.supabase.co)."
    );
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error(
      "VITE_SUPABASE_URL harus menggunakan protokol https:// atau http://."
    );
  }

  if (publishableKey.startsWith("sb_secret_")) {
    throw new Error(
      "VITE_SUPABASE_PUBLISHABLE_KEY tidak boleh menggunakan Secret Key. Gunakan Supabase Publishable Key untuk aplikasi frontend."
    );
  }

  return {
    url,
    publishableKey,
  };
}

export function isSupabaseConfigured(): boolean {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  return Boolean(url && key);
}

let cachedClient: SupabaseClient | null = null;

/**
 * Returns the singleton browser Supabase client configured with the project URL
 * and Publishable Key. Validates environment variables before initialization.
 */
export function getSupabaseClient(): SupabaseClient {
  if (cachedClient) {
    return cachedClient;
  }

  const { url, publishableKey } = validateSupabaseEnv(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  );

  cachedClient = createClient(url, publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  return cachedClient;
}
