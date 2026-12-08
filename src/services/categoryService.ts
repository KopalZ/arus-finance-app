import { DEFAULT_USER_ID, INITIAL_MOCK_CATEGORIES } from "../data/mockData";
import type { Category, CategoryType } from "../types/transaction";

export interface ICategoryService {
  list(options?: { includeInactive?: boolean }): Promise<Category[]>;
  create(name: string, categoryType: CategoryType): Promise<Category>;
  update(id: string, name: string): Promise<Category>;
  deactivate(id: string): Promise<Category>;
  reactivate(id: string): Promise<Category>;
  reset(): Promise<Category[]>;
}

/**
 * Phase 2/Step 4 in-memory async mock implementation of ICategoryService.
 * Enforces unique category names (case-insensitive) per user and type across INCOME/EXPENSE.
 */
export class MockCategoryService implements ICategoryService {
  private items: Category[] = INITIAL_MOCK_CATEGORIES.map((item) => ({ ...item }));

  async list(options?: { includeInactive?: boolean }): Promise<Category[]> {
    const includeInactive = options?.includeInactive ?? false;
    return this.items
      .filter((cat) => (includeInactive ? true : cat.isActive))
      .map((cat) => ({ ...cat }));
  }

  async create(name: string, categoryType: CategoryType): Promise<Category> {
    if (categoryType !== "INCOME" && categoryType !== "EXPENSE") {
      throw new Error("Jenis kategori hanya boleh INCOME atau EXPENSE.");
    }

    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Nama kategori wajib diisi.");
    }

    const duplicate = this.items.find(
      (cat) =>
        cat.userId === DEFAULT_USER_ID &&
        cat.categoryType === categoryType &&
        cat.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      throw new Error(
        duplicate.isActive
          ? "Kategori aktif dengan nama dan jenis yang sama sudah ada."
          : "Kategori nonaktif dengan nama dan jenis yang sama sudah ada. Aktifkan kembali kategori tersebut alih-alih membuat duplikat."
      );
    }

    const now = new Date().toISOString();
    const created: Category = {
      id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      userId: DEFAULT_USER_ID,
      name: trimmed,
      categoryType,
      isDefault: false,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.items = [...this.items, created];
    return { ...created };
  }

  async update(id: string, name: string): Promise<Category> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Nama kategori wajib diisi.");
    }

    const existing = this.items.find((cat) => cat.id === id);
    if (!existing) {
      throw new Error(`Kategori ${id} tidak ditemukan.`);
    }

    const duplicate = this.items.find(
      (cat) =>
        cat.id !== id &&
        cat.userId === existing.userId &&
        cat.categoryType === existing.categoryType &&
        cat.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      throw new Error(
        duplicate.isActive
          ? "Kategori aktif dengan nama dan jenis yang sama sudah ada."
          : "Kategori nonaktif dengan nama dan jenis yang sama sudah ada."
      );
    }

    const updated: Category = {
      ...existing,
      name: trimmed,
      updatedAt: new Date().toISOString(),
    };
    this.items = this.items.map((cat) => (cat.id === id ? updated : cat));
    return { ...updated };
  }

  async deactivate(id: string): Promise<Category> {
    const existing = this.items.find((cat) => cat.id === id);
    if (!existing) {
      throw new Error(`Kategori ${id} tidak ditemukan.`);
    }

    const updated: Category = {
      ...existing,
      isActive: false,
      updatedAt: new Date().toISOString(),
    };
    this.items = this.items.map((cat) => (cat.id === id ? updated : cat));
    return { ...updated };
  }

  async reactivate(id: string): Promise<Category> {
    const existing = this.items.find((cat) => cat.id === id);
    if (!existing) {
      throw new Error(`Kategori ${id} tidak ditemukan.`);
    }

    const duplicateActive = this.items.some(
      (cat) =>
        cat.id !== id &&
        cat.isActive &&
        cat.userId === existing.userId &&
        cat.categoryType === existing.categoryType &&
        cat.name.toLowerCase() === existing.name.toLowerCase()
    );
    if (duplicateActive) {
      throw new Error("Kategori aktif dengan nama dan jenis yang sama sudah ada.");
    }

    const updated: Category = {
      ...existing,
      isActive: true,
      updatedAt: new Date().toISOString(),
    };
    this.items = this.items.map((cat) => (cat.id === id ? updated : cat));
    return { ...updated };
  }

  async reset(): Promise<Category[]> {
    this.items = INITIAL_MOCK_CATEGORIES.map((item) => ({ ...item }));
    return this.list();
  }
}

export const categoryService: ICategoryService = new MockCategoryService();
