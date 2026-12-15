import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "../../lib/supabase";
import type { Category, CategoryType } from "../../types/transaction";
import type { ICategoryService } from "../categoryService";
import {
  mapCategoryRowToDomain,
  mapCategoryToActivePayload,
  mapCategoryToInsertPayload,
  mapCategoryToRenamePayload,
  mapSupabasePostgrestError,
} from "./mappers";
import type { CategoryRow } from "./mappers";

const CATEGORY_SELECT_COLUMNS =
  "id, user_id, name, category_type, is_default, is_active, created_at, updated_at";

/**
 * Supabase Cloud PostgreSQL implementation of ICategoryService (Migration Stage 7).
 * Strictly honors column-level INSERT (name, category_type) and UPDATE (name, is_active) grants
 * and never performs hard deletes.
 */
export class SupabaseCategoryService implements ICategoryService {
  private readonly getClient: () => SupabaseClient;

  constructor(getClient: () => SupabaseClient = getSupabaseClient) {
    this.getClient = getClient;
  }

  async list(options?: { includeInactive?: boolean }): Promise<Category[]> {
    const includeInactive = options?.includeInactive ?? true;
    const client = this.getClient();

    let query = client
      .from("categories")
      .select(CATEGORY_SELECT_COLUMNS)
      .order("category_type", { ascending: true })
      .order("is_default", { ascending: false })
      .order("name", { ascending: true });

    if (!includeInactive) {
      query = query.eq("is_active", true);
    }

    const { data, error } = await query;

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal memuat daftar kategori.");
    }

    return ((data ?? []) as CategoryRow[]).map(mapCategoryRowToDomain);
  }

  async create(name: string, categoryType: CategoryType): Promise<Category> {
    if (categoryType !== "INCOME" && categoryType !== "EXPENSE") {
      throw new Error("Jenis kategori hanya boleh INCOME atau EXPENSE.");
    }

    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Nama kategori wajib diisi.");
    }

    const client = this.getClient();
    const payload = mapCategoryToInsertPayload(trimmed, categoryType);

    const { data, error } = await client
      .from("categories")
      .insert(payload)
      .select(CATEGORY_SELECT_COLUMNS)
      .single();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal menambahkan kategori baru.");
    }

    return mapCategoryRowToDomain(data as CategoryRow);
  }

  async update(id: string, name: string): Promise<Category> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Nama kategori wajib diisi.");
    }

    const client = this.getClient();
    const payload = mapCategoryToRenamePayload(trimmed);

    const { data, error } = await client
      .from("categories")
      .update(payload)
      .eq("id", id)
      .select(CATEGORY_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      throw mapSupabasePostgrestError(error, "Gagal memperbarui nama kategori.");
    }

    if (!data) {
      throw new Error("Kategori tidak ditemukan atau bukan milik akun Anda.");
    }

    return mapCategoryRowToDomain(data as CategoryRow);
  }

  async deactivate(id: string): Promise<Category> {
    return this.setActiveStatus(id, false);
  }

  async reactivate(id: string): Promise<Category> {
    return this.setActiveStatus(id, true);
  }

  private async setActiveStatus(id: string, isActive: boolean): Promise<Category> {
    const client = this.getClient();
    const payload = mapCategoryToActivePayload(isActive);

    const { data, error } = await client
      .from("categories")
      .update(payload)
      .eq("id", id)
      .select(CATEGORY_SELECT_COLUMNS)
      .maybeSingle();

    if (error) {
      throw mapSupabasePostgrestError(
        error,
        isActive ? "Gagal mengaktifkan kembali kategori." : "Gagal menonaktifkan kategori."
      );
    }

    if (!data) {
      throw new Error("Kategori tidak ditemukan atau bukan milik akun Anda.");
    }

    return mapCategoryRowToDomain(data as CategoryRow);
  }

  /**
   * PostgreSQL rows are already isolated per user by RLS; avoid querying DB during sign-out resets.
   */
  async reset(): Promise<Category[]> {
    return [];
  }
}
