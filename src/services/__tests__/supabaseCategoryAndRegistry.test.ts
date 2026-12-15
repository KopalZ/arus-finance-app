import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { createServiceRegistry } from "../index";
import { SupabaseProfileService } from "../profileService";
import { SupabaseAccountService } from "../supabase/supabaseAccountService";
import {
  mapCategoryRowToDomain,
  mapCategoryToActivePayload,
  mapCategoryToInsertPayload,
  mapCategoryToRenamePayload,
  mapProfileRowToDomain,
  mapProfileToUpdateNamePayload,
  mapSupabasePostgrestError,
} from "../supabase/mappers";
import type { CategoryRow, ProfileRow } from "../supabase/mappers";
import { SupabaseCategoryService } from "../supabase/supabaseCategoryService";

interface RecordedQueryCall {
  table: string;
  operation: "select" | "insert" | "update";
  payload?: Record<string, unknown>;
  filters: Array<{ column: string; value: unknown }>;
  orders: Array<{ column: string; ascending: boolean }>;
}

function createStubSupabaseClient(options: {
  nextData?: unknown;
  nextError?: unknown;
} = {}) {
  const calls: RecordedQueryCall[] = [];

  const client = {
    from(table: string) {
      const state: RecordedQueryCall = {
        table,
        operation: "select",
        filters: [],
        orders: [],
      };

      const builder = {
        select() {
          if (state.operation === "select") {
            calls.push(state);
          }
          return builder;
        },
        insert(payload: Record<string, unknown>) {
          state.operation = "insert";
          state.payload = payload;
          calls.push(state);
          return builder;
        },
        update(payload: Record<string, unknown>) {
          state.operation = "update";
          state.payload = payload;
          calls.push(state);
          return builder;
        },
        eq(column: string, value: unknown) {
          state.filters.push({ column, value });
          return builder;
        },
        order(column: string, opts?: { ascending?: boolean }) {
          state.orders.push({ column, ascending: opts?.ascending ?? true });
          return builder;
        },
        async single() {
          return {
            data: options.nextError ? null : options.nextData ?? null,
            error: options.nextError ?? null,
          };
        },
        async maybeSingle() {
          return {
            data: options.nextError ? null : options.nextData ?? null,
            error: options.nextError ?? null,
          };
        },
        then<TResult1 = { data: unknown; error: unknown }>(
          onfulfilled?:
            | ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>)
            | null
        ) {
          return Promise.resolve({
            data: options.nextError ? null : options.nextData ?? [],
            error: options.nextError ?? null,
          }).then(onfulfilled ?? undefined);
        },
      };

      return builder;
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    calls,
  };
}

describe("Supabase Mappers & Error Translation", () => {
  it("maps CategoryRow snake_case <-> TypeScript camelCase accurately", () => {
    const row: CategoryRow = {
      id: "cat-uuid-1",
      user_id: "user-uuid-1",
      name: "Kesehatan",
      category_type: "EXPENSE",
      is_default: false,
      is_active: true,
      created_at: "2026-12-15T01:00:00Z",
      updated_at: "2026-12-15T02:00:00Z",
    };

    expect(mapCategoryRowToDomain(row)).toEqual({
      id: "cat-uuid-1",
      userId: "user-uuid-1",
      name: "Kesehatan",
      categoryType: "EXPENSE",
      isDefault: false,
      isActive: true,
      createdAt: "2026-12-15T01:00:00Z",
      updatedAt: "2026-12-15T02:00:00Z",
    });
  });

  it("maps ProfileRow cleanly using canonical auth email and builds column-safe update payloads", () => {
    const profileRow: ProfileRow = {
      id: "user-uuid-1",
      full_name: "Raka Pratama",
      base_currency: "IDR",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-02T00:00:00Z",
    };

    expect(mapProfileRowToDomain(profileRow, "raka@arus.id")).toEqual({
      id: "user-uuid-1",
      fullName: "Raka Pratama",
      email: "raka@arus.id",
      baseCurrency: "IDR",
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-02T00:00:00Z",
    });

    expect(mapProfileToUpdateNamePayload("  Nama Baru  ")).toEqual({
      full_name: "Nama Baru",
    });
    expect(mapCategoryToInsertPayload("  Bonus  ", "INCOME")).toEqual({
      name: "Bonus",
      category_type: "INCOME",
    });
    expect(mapCategoryToRenamePayload("  Bonus Tahunan  ")).toEqual({
      name: "Bonus Tahunan",
    });
    expect(mapCategoryToActivePayload(false)).toEqual({ is_active: false });
  });

  it("maps 23505, 42501, 401/JWT expired, and network errors into Indonesian messages", () => {
    const dupErr = mapSupabasePostgrestError({
      code: "23505",
      message: 'duplicate key value violates unique constraint "uq_categories_unique_name_ci"',
    });
    expect(dupErr.message).toContain("Nama kategori sudah digunakan");
    expect(dupErr.message).toContain("nonaktif");

    const rlsErr = mapSupabasePostgrestError({
      code: "42501",
      message: "permission denied for table categories",
    });
    expect(rlsErr.message).toContain("RLS");

    const authErr = mapSupabasePostgrestError({
      status: 401,
      message: "JWT expired",
    });
    expect(authErr.message).toContain("Sesi login Anda telah berakhir");

    const netErr = mapSupabasePostgrestError(new TypeError("Failed to fetch"));
    expect(netErr.message).toContain("Gagal terhubung ke server Supabase");
  });
});

describe("SupabaseCategoryService & SupabaseProfileService Column-Level Payloads", () => {
  const sampleRow: CategoryRow = {
    id: "cat-uuid-new",
    user_id: "user-uuid-1",
    name: "Kesehatan",
    category_type: "EXPENSE",
    is_default: false,
    is_active: true,
    created_at: "2026-12-15T10:00:00Z",
    updated_at: "2026-12-15T10:00:00Z",
  };

  it("sends ONLY (name, category_type) on create() and rejects invalid TRANSFER type", async () => {
    const { client, calls } = createStubSupabaseClient({ nextData: sampleRow });
    const service = new SupabaseCategoryService(() => client);

    const created = await service.create("  Kesehatan  ", "EXPENSE");
    expect(created.name).toBe("Kesehatan");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.table).toBe("categories");
    expect(calls[0]?.operation).toBe("insert");
    expect(calls[0]?.payload).toEqual({
      name: "Kesehatan",
      category_type: "EXPENSE",
    });
    expect(Object.keys(calls[0]?.payload ?? {})).toEqual(["name", "category_type"]);

    await expect(
      service.create("Transfer", "TRANSFER" as unknown as "EXPENSE")
    ).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });

  it("sends ONLY { name } on update() and ONLY { is_active } on deactivate/reactivate()", async () => {
    const { client, calls } = createStubSupabaseClient({
      nextData: { ...sampleRow, name: "Kuliner" },
    });
    const service = new SupabaseCategoryService(() => client);

    await service.update("cat-uuid-new", "  Kuliner  ");
    await service.deactivate("cat-uuid-new");
    await service.reactivate("cat-uuid-new");

    expect(calls[0]?.payload).toEqual({ name: "Kuliner" });
    expect(Object.keys(calls[0]?.payload ?? {})).toEqual(["name"]);

    expect(calls[1]?.payload).toEqual({ is_active: false });
    expect(Object.keys(calls[1]?.payload ?? {})).toEqual(["is_active"]);

    expect(calls[2]?.payload).toEqual({ is_active: true });
    expect(Object.keys(calls[2]?.payload ?? {})).toEqual(["is_active"]);
  });

  it("translates DB unique constraint errors on create() and performs zero network calls on reset()", async () => {
    const { client, calls } = createStubSupabaseClient({
      nextError: {
        code: "23505",
        message: 'duplicate key value violates unique constraint "uq_categories_unique_name_ci"',
      },
    });
    const service = new SupabaseCategoryService(() => client);

    await expect(service.create("Belanja", "EXPENSE")).rejects.toThrow(/nonaktif/i);

    const callsBeforeReset = calls.length;
    const resetResult = await service.reset();
    expect(resetResult).toEqual([]);
    expect(calls.length).toBe(callsBeforeReset);
  });

  it("SupabaseProfileService.updateFullName sends ONLY { full_name }", async () => {
    const { client, calls } = createStubSupabaseClient({
      nextData: { full_name: "Andi Wijaya" },
    });
    const svc = new SupabaseProfileService(() => client);

    const saved = await svc.updateFullName("user-uuid-1", "  Andi Wijaya  ");
    expect(saved).toBe("Andi Wijaya");
    expect(calls[0]?.table).toBe("profiles");
    expect(calls[0]?.payload).toEqual({ full_name: "Andi Wijaya" });
    expect(Object.keys(calls[0]?.payload ?? {})).toEqual(["full_name"]);
  });
});

describe("Service Registry Mode Isolation (src/services/index.ts)", () => {
  it("loads mock data in mock mode and keeps un-migrated services empty in supabase mode", async () => {
    const mockRegistry = createServiceRegistry("mock");
    expect(await mockRegistry.accountService.list({ includeInactive: true })).toHaveLength(7);
    expect(await mockRegistry.categoryService.list({ includeInactive: true })).toHaveLength(6);
    expect((await mockRegistry.transactionService.list()).length).toBeGreaterThan(0);

    const supabaseRegistry = createServiceRegistry("supabase");
    expect(supabaseRegistry.categoryService).toBeInstanceOf(SupabaseCategoryService);
    expect(supabaseRegistry.accountService).toBeInstanceOf(SupabaseAccountService);
    expect(await supabaseRegistry.transactionService.list({ includeDeleted: true })).toEqual([]);
    expect(await supabaseRegistry.adjustmentService.list({ includeDeleted: true })).toEqual([]);

    // Resetting empty transitional services must also keep them empty
    await supabaseRegistry.transactionService.reset();
    await supabaseRegistry.adjustmentService.reset();
    expect(await supabaseRegistry.transactionService.list({ includeDeleted: true })).toEqual([]);
  });
});
