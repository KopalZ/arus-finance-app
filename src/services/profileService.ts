import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "../lib/supabase";
import type { UserProfile } from "../types/transaction";
import {
  mapProfileRowToDomain,
  mapProfileToUpdateNamePayload,
  mapSupabasePostgrestError,
} from "./supabase/mappers";
import type { ProfileRow } from "./supabase/mappers";

const PROFILE_SELECT_COLUMNS = "id, full_name, base_currency, created_at, updated_at";

export interface IProfileService {
  getProfileName(userId: string): Promise<string | null>;
  getProfile(userId: string, authEmail: string): Promise<UserProfile | null>;
  updateFullName(userId: string, fullName: string): Promise<string>;
}

/**
 * Encapsulates reads and updates on public.profiles so AuthContext and UI
 * adhere strictly to column-level GRANT UPDATE (full_name) and canonical auth.users.email.
 */
export class SupabaseProfileService implements IProfileService {
  private readonly getClient: () => SupabaseClient;

  constructor(getClient: () => SupabaseClient = getSupabaseClient) {
    this.getClient = getClient;
  }

  async getProfileName(userId: string): Promise<string | null> {
    const client = this.getClient();
    const { data, error } = await client
      .from("profiles")
      .select("full_name")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal mengambil nama profil pengguna.");
    }

    if (!data) {
      return null;
    }

    return typeof data.full_name === "string" ? data.full_name : null;
  }

  async getProfile(userId: string, authEmail: string): Promise<UserProfile | null> {
    const client = this.getClient();
    const { data, error } = await client
      .from("profiles")
      .select(PROFILE_SELECT_COLUMNS)
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal mengambil profil pengguna.");
    }

    if (!data) {
      return null;
    }

    return mapProfileRowToDomain(data as ProfileRow, authEmail);
  }

  async updateFullName(userId: string, fullName: string): Promise<string> {
    const trimmed = fullName.trim();
    if (trimmed.length < 2) {
      throw new Error("Nama lengkap minimal 2 karakter.");
    }

    const client = this.getClient();
    const payload = mapProfileToUpdateNamePayload(trimmed);

    const { data, error } = await client
      .from("profiles")
      .update(payload)
      .eq("id", userId)
      .select("full_name")
      .maybeSingle();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal memperbarui nama profil.");
    }

    if (!data) {
      throw new Error("Data profil pengguna tidak ditemukan di database.");
    }

    return typeof data.full_name === "string" ? data.full_name : trimmed;
  }
}

export const profileService: IProfileService = new SupabaseProfileService();
