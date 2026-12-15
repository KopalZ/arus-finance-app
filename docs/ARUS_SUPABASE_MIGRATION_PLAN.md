# Arus — Rencana Migrasi ke Supabase Cloud

**Status:** Rencana Migrasi Terfinalisasi Step 5.2.2 (Tahap 4 selesai di Step 5.2.1; siap penulisan & eksekusi SQL Tahap 1–3; belum dijalankan ke DB)
**Target Infrastruktur:** Supabase Cloud Hosted Project (SQL Editor / Dashboard) + Cloudflare Pages / Vite SPA
**Batasan Lingkungan:** **Tanpa Docker** dan **tanpa database lokal**. Seluruh konfigurasi database dan pengujian integrasi berjalan pada hosted project Supabase Cloud (memisahkan environment development/testing dan production).

---

## Kebijakan Konfigurasi Email Confirmation & Pengujian Auth

- **Project Development Awal:** Boleh menonaktifkan *Email Confirmation* sementara di Supabase Auth Dashboard untuk mempercepat pengujian iteratif flow signup/CRUD awal.
- **External Testing & Production:** Wajib **mengaktifkan kembali *Email Confirmation*** sebelum pengguna eksternal atau rilis produksi. Jangan pernah mengasumsikan pengaturan development cocok untuk production.
- **Skenario Auth Wajib Diuji Sebelum External Testing / Production:**
  1. Signup akun baru (termasuk verifikasi provisioning atomik `profiles` + 6 kategori default).
  2. Konfirmasi email (*email verification link* & redirect URL).
  3. Login (`signInWithPassword`).
  4. Logout (`signOut` + pembersihan state memori aplikasi).
  5. Reset password (`resetPasswordForEmail` + update password baru).
  6. Perubahan alamat email (`supabase.auth.updateUser({ email })` + verifikasi sumber kanonik `auth.users.email`).

---

## Strategi Mempertahankan Mock Services Selama & Setelah Migrasi

- Seluruh `Mock*Service` (`MockAccountService`, `MockCategoryService`, `MockTransactionService`, `MockAccountAdjustmentService`) **tetap dipertahankan**.
- Suite unit test Vitest (`src/domain/accounting/__tests__/`, `src/services/__tests__/`) terus berjalan cepat secara offline/deterministik terhadap pure accounting engine dan `Mock*Service`.
- Service registry (`src/services/index.ts`) menggunakan `VITE_DATA_PROVIDER=mock|supabase` untuk beralih mulus antara mode mock dan Supabase Cloud tanpa mengubah komponen UI, sekaligus menyediakan jalur *rollback* instan.

---

## Tahapan Migrasi Terurut (12 Tahap)

### Tahap 1 — Setup Supabase Cloud Project

- **Tujuan:** Menyiapkan project Supabase Cloud dev/testing, mengaktifkan provider Auth Email/Password, mencatat `Project URL` & `Publishable Key`, serta mengatur *Email Confirmation* sesuai fase (boleh nonaktif di dev awal; wajib aktif sebelum external testing/production).
- **File yang Terpengaruh:** Tidak ada perubahan source code aplikasi.
- **Risiko:** Memakai satu project untuk dev dan production, atau mengekspos `service_role` key ke env klien.
- **Acceptance Criteria:**
  - Project Supabase Cloud aktif; Redirect URL lokal (`http://localhost:5173`) terkonfigurasi.
  - `service_role` key hanya berada di server/dashboard, tidak pernah di codebase frontend.
- **Cara Rollback:** Nonaktifkan atau hapus project dev Supabase Cloud; frontend tetap berjalan normal dengan mode mock.

---

### Tahap 2 — Schema, Constraints, Locking Triggers, & Provisioning Trigger (SQL Editor)

- **Tujuan:** Menerapkan 5 tabel inti (`profiles`, `accounts` tanpa `deleted_at`/`deleted_by`, `categories`, `transactions` tanpa `email_connection_id` dengan `chk_tx_deleted_metadata`, `account_adjustments` append-only tanpa `deleted_at` maupun `updated_at` dengan `chk_adj_amount_nonzero` `amount_delta <> 0`) memakai `TEXT + CHECK` constraints, kebijakan FK (`profiles.id -> auth.users.id` memakai **`ON DELETE CASCADE`**, sedangkan seluruh FK domain yang mereferensikan `profiles`, relasi antar-tabel keuangan, serta FK audit `deleted_by`/`created_by` memakai **`ON DELETE RESTRICT`**) + composite FKs (`MATCH SIMPLE`), trigger `transactions BEFORE INSERT / UPDATE` ber-branch `TG_OP` (`INSERT` hanya membaca `NEW`, `UPDATE` mengumpulkan `OLD` dan `NEW`, membuang `NULL`/duplikat, mengunci berurutan `id ASC FOR UPDATE`, mengecek preservasi historis per kolom lewat `IS DISTINCT FROM` / `IS NOT DISTINCT FROM`, dan memvalidasi akun/kategori `is_active = true` saat `restore`), trigger penguncian `opening_balance` (mengizinkan inisialisasi pertama `NULL -> diketahui`, lalu mengunci perubahan berikutnya bila ada transaksi aktif/soft-deleted atau adjustment) dan `account_type`, trigger `updated_at := now()` & audit metadata transaksi, trigger `account_adjustments BEFORE INSERT` (menegakkan seluruh aturan `CORRECTION` direct `INSERT` & anti-bypass `VALUATION` dengan batas `>` / `<=` identik dengan `calculations.ts`), serta trigger `AFTER INSERT ON auth.users` (`SECURITY DEFINER`, `SET search_path = ''`, schema-qualified names) yang menyisipkan `profiles` + 6 kategori bawaan sesuai definisi seed `INITIAL_MOCK_CATEGORIES` di `src/data/mockData.ts` (`docs/ARUS_DATABASE_SCHEMA.md`).
- **File yang Terpengaruh:** Dijalankan langsung melalui Supabase Cloud SQL Editor.
- **Risiko:**
  - Konflik `ON DELETE RESTRICT` saat membersihkan user uji jika tidak memakai prosedur penghapusan terurut (`account_adjustments -> transactions -> categories -> accounts -> profiles -> auth.users`).
  - Kegagalan query schema-qualified di trigger `handle_new_user()` menggagalkan signup user.
- **Acceptance Criteria:**
  - Kelima tabel terbentuk dengan PK `UUID` dan `NUMERIC(20,2)`.
  - Registrasi user uji otomatis membuat 1 `profiles` (tanpa `email`) dan 6 `categories` default (`Gaji`, `Pendapatan Lepas`, `Makanan & Minuman`, `Transportasi`, `Belanja`, `Tagihan` dengan `is_default = true`), dan rollback penuh bila provisioning gagal.
  - `chk_tx_deleted_metadata` + trigger menolak `deleted_at` tanpa `deleted_by`, memaksa `deleted_by = auth.uid()` & `updated_at := now()`, serta membersihkan metadata saat restore.
  - Trigger `accounts` mengizinkan inisialisasi pertama `opening_balance` dari `NULL` ke nilai diketahui (`>= 0`, termasuk `0`), dan mengunci perubahan berikutnya apabila akun memiliki transaksi aktif maupun soft-deleted atau adjustment.
- **Cara Rollback:** Jalankan skrip pembersihan terurut dan drop trigger/fungsi/tabel di SQL Editor project dev.

---

### Tahap 3 — Privileges, RLS Policies, & Security Testing di Supabase Cloud

- **Tujuan:** Menerapkan seluruh `REVOKE`/`GRANT` minimal hingga **column-level `INSERT` dan column-level `UPDATE`** (`anon` ditolak total; `authenticated` mendapat column-level `INSERT` pada `accounts`, `categories`, `transactions`, dan `account_adjustments` serta column-level `UPDATE` pada `profiles`, `accounts`, `categories`, dan `transactions` dengan proteksi ketat atas seluruh kolom sistem seperti `id`, `user_id`, `currency`, `is_default`, `source_type`, `created_at`, `updated_at`, `created_by`, `deleted_by` — di mana `updated_at` hanya berlaku pada 4 tabel yang memilikinya dan `account_adjustments` tidak memiliki `updated_at`; plus `EXECUTE` pada `record_investment_valuation`, tanpa `DELETE` pada semua tabel dan tanpa `UPDATE` pada `account_adjustments`), mengaktifkan `ENABLE + FORCE ROW LEVEL SECURITY`, dan menguji penolakan direct PostgREST bypass (`docs/ARUS_RLS_SECURITY_DESIGN.md`).
- **File yang Terpengaruh:** Dijalankan langsung di Supabase Cloud SQL Editor.
- **Risiko:** Celah *bypass* lewat `POST /rest/v1/account_adjustments` jika `BEFORE INSERT` trigger tidak menegakkan validasi penuh yang sama dengan RPC `record_investment_valuation`, payload service klien gagal `42501` jika masih mengirim kolom sistem saat `INSERT`, atau lupa memberi column-level `UPDATE` pada `accounts` yang dibutuhkan `SELECT ... FOR UPDATE`.
- **Acceptance Criteria:**
  - Role `anon` ditolak total di seluruh tabel dan RPC.
  - Uji silang User A vs User B gagal membaca maupun mereferensikan UUID `account_id`/`category_id` milik user lain.
  - **Acceptance Test Penolakan Spoofing Kolom Sistem pada `INSERT`:** Permintaan `POST`/`INSERT` langsung yang mencoba mengirim atau memalsukan kolom sistem (`id`, `user_id`, `currency`, `is_default`, `is_active` saat insert, `created_at`, `updated_at`, `created_by`, `deleted_at`, `deleted_by`, `deletion_reason` sesuai tabel masing-masing) ditolak keras oleh PostgreSQL (`42501`).
  - `PATCH` langsung ke kolom terproteksi (`id`, `user_id`, `currency`, `category_type`, `is_default`, `source_type`, `created_at`, `updated_at`, `deleted_by`) ditolak (`42501`).
  - Direct PostgREST `POST /account_adjustments` dengan `VALUATION` backdated atau `amount_delta` palsu ditolak oleh trigger; `PATCH`/`DELETE` ke `account_adjustments` ditolak.
  - `SELECT ... FOR UPDATE` pada `accounts` berjalan mulus di dalam RPC `record_investment_valuation` (`SECURITY INVOKER`) maupun trigger transaksi.
- **Cara Rollback:** Revisi/drop policy dan privilege spesifik di SQL Editor sebelum memulai integrasi frontend.

---

### Tahap 4 — Supabase Client & Environment Configuration *(Selesai di Step 5.2.1)*

- **Tujuan:** Memasang `@supabase/supabase-js`, membuat singleton client terpusat di `src/lib/supabase.ts` (`getSupabaseClient()`, `validateSupabaseEnv()`, `isSupabaseConfigured()`), dan mendefinisikan environment variables `.env.local` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, diabaikan `.gitignore`).
- **File yang Terpengaruh:**
  - `package.json`, `package-lock.json` (`@supabase/supabase-js` `^2.120.0`)
  - `.env.local` (diabaikan git), opsional `.env.example`
  - Baru: `src/lib/supabase.ts`, `src/vite-env.d.ts`
- **Risiko:** Env hilang saat runtime, atau penempatan kunci rahasia (`sb_secret_` / `service_role`) pada prefix `VITE_*`.
- **Acceptance Criteria:**
  - `npx tsc -b --noEmit`, `npm run lint`, `npm run build`, dan `npm test` lulus.
  - `validateSupabaseEnv()` memblokir prefiks `sb_secret_` dan memberi pesan jelas jika `VITE_SUPABASE_URL` atau `VITE_SUPABASE_PUBLISHABLE_KEY` belum terisi.
- **Cara Rollback:** Hapus pemakaian client atau gunakan mode mock sampai integrasi service dimulai.

---

### Tahap 5 — AuthContext, Isolasi Sesi, & Route Protection

- **Tujuan:** Menghubungkan `LoginPage`, `RegisterPage`, `TopHeader` (logout nyata), dan `SettingsPage` (edit `profiles.full_name` vs perubahan email via `supabase.auth.updateUser()`, sesuai **OD-5.1-01**) ke Supabase Auth, memasang `ProtectedRoute` pada `/app/*`, serta mereset state memori `AppStateContext` saat logout atau pergantian user.
- **File yang Terpengaruh:**
  - Baru: `src/context/AuthContext.tsx`, `src/context/useAuth.ts`, `src/components/auth/ProtectedRoute.tsx`
  - Diperbarui: `src/app/App.tsx`, `src/app/router.tsx`, `src/pages/LoginPage.tsx`, `src/pages/RegisterPage.tsx`, `src/pages/SettingsPage.tsx`, `src/components/layout/TopHeader.tsx`, `src/context/AppStateContext.tsx`
- **Risiko:** Kebocoran tampilan data antar akun jika `AppStateContext` tidak langsung di-reset pada `onAuthStateChange`, atau kebingungan UX saat Email Confirmation diaktifkan.
- **Acceptance Criteria:**
  - Akses ke `/app/*` tanpa sesi diarahkan ke `/login`.
  - Logout membersihkan sesi Supabase dan seluruh state React di memori.
  - Email user di UI selalu bersumber dari `session.user.email`.
- **Cara Rollback:** Kembalikan `VITE_DATA_PROVIDER=mock` atau revert commit Tahap 5.

---

### Tahap 6 — Service Registry / Factory & Penanganan Error State

- **Tujuan:** Memisahkan `AppStateContext` dari singleton `Mock*Service` konkret melalui `src/services/index.ts`, menambah `profileService`, serta menampilkan loading & error handling saat fetch awal gagal.
- **File yang Terpengaruh:**
  - Baru: `src/services/index.ts`, `src/services/profileService.ts`
  - Diperbarui: `src/context/AppStateContext.tsx`, `src/context/useAppState.ts`, `src/components/layout/AppLayout.tsx`
- **Risiko:** Ketidaksinkronan interface antara mock service dan service Supabase baru.
- **Acceptance Criteria:**
  - `AppStateContext` tidak lagi meng-import `Mock*Service` langsung.
  - Kegagalan network/RLS saat load awal tertangkap rapi di state UI tanpa unhandled rejection.
  - Seluruh unit test Vitest tetap lulus.
- **Cara Rollback:** Set `VITE_DATA_PROVIDER=mock` di `.env.local`.

---

### Tahap 7 — Migrasi `CategoryService` (`SupabaseCategoryService`)

- **Tujuan:** Mengimplementasikan `ICategoryService` pada tabel `categories` (`list`, `create`, `update`, `deactivate`, `reactivate`).
- **File yang Terpengaruh:**
  - Baru: `src/services/supabase/supabaseCategoryService.ts`, `src/services/supabase/mappers.ts`
  - Diperbarui: `src/services/index.ts`
- **Risiko:** Pelanggaran unique index case-insensitive (`23505`) saat membuat/mengubah nama bentrok dengan kategori nonaktif (**OD-5.1-06**) perlu dipetakan ke pesan Bahasa Indonesia yang jelas.
- **Acceptance Criteria:**
  - 6 kategori default terbaca otomatis untuk user baru; `create()` hanya mengirim `(name, category_type)` sesuai column-level `INSERT`, serta rename (tanpa mengubah `id`), nonaktif, dan reaktivasi bertahan lintas reload.
- **Cara Rollback:** Kembalikan provider `categoryService` di `src/services/index.ts` ke `MockCategoryService`.

---

### Tahap 8 — Migrasi `AccountService` (`SupabaseAccountService`) & Penyelarasan Lifecycle

- **Tujuan:** Mengimplementasikan `IAccountService` pada tabel `accounts` (`opening_balance NULL` vs `0` terjaga sebagai `NUMERIC(20,2)`), memensiunkan method deprecated `archive()` serta `deletedAt`/`deletedBy` pada `Account` (**OD-5.1-02**), dan menyelaraskan `accountService.ts` & `AccountDialog.tsx` agar **mengizinkan inisialisasi pertama `opening_balance` dari `NULL` → nilai diketahui (`>= 0`, termasuk `0`)** disertai pemeriksaan transaksi historis di bawah `opening_balance_date`, namun tetap mengunci perubahan berikutnya sesudah baseline diketahui apabila sudah ada transaksi (aktif maupun soft-deleted) atau adjustment (**TR-5.1-03**).
- **File yang Terpengaruh:**
  - Baru: `src/services/supabase/supabaseAccountService.ts`
  - Diperbarui: `src/services/supabase/mappers.ts`, `src/services/index.ts`, `src/types/account.ts`, `src/services/accountService.ts`, `src/components/accounts/AccountDialog.tsx`, komponen & unit test terkait
- **Risiko:** Konversi `NUMERIC` dari PostgREST keliru mengubah `null` menjadi `0`, transaksi pra-baseline (`< opening_balance_date`) tidak dijelaskan ke pengguna saat inisialisasi awal `NULL -> diketahui`, atau refactor `Account` lifecycle memengaruhi unit test lama.
- **Acceptance Criteria:**
  - Saldo awal `null` tersimpan `NULL` (`"Belum diatur"`) dan `0` tersimpan `0` (`KNOWN`); `create()` hanya mengirim 6 kolom yang diizinkan (`name, account_type, institution_name, opening_balance, opening_balance_date, notes`).
  - Rekening dengan `opening_balance = NULL` tetap dapat diinisialisasi pertama kali ke nilai diketahui (termasuk `0`) meskipun sudah ada transaksi; transaksi sebelum `opening_balance_date` tidak dihitung ke saldo pasca-baseline dan diperiksa/diinformasikan secara eksplisit di UI.
  - Setelah baseline diketahui (`opening_balance IS NOT NULL`), perubahan saldo awal/tanggal berikutnya ditolak di frontend maupun trigger DB apabila rekening memiliki transaksi (aktif atau soft-deleted) atau adjustment.
  - Adjustment (`VALUATION` maupun `CORRECTION`) tetap ditolak jika `opening_balance IS NULL`.
  - Nonaktifkan/aktifkan kembali akun bertahan setelah refresh browser dengan satu status tunggal `isActive`.
- **Cara Rollback:** Kembalikan provider `accountService` ke `MockAccountService` atau revert perubahan `Account` lifecycle.

---

### Tahap 9 — Migrasi `TransactionService` (`SupabaseTransactionService`) & `preservedAccountId`

- **Tujuan:** Mengimplementasikan `ITransactionService` pada tabel `transactions` (JOIN `categories(name)`, `TRANSFER` satu baris atomik, `softDelete`/`restore` dengan audit metadata server-authoritative dan locking `TG_OP` di DB), serta menambahkan `preservedAccountId`/`preservedDestinationAccountId` di `validation.ts` dan `TransactionDialog.tsx` selaras dengan `preservedCategoryId` (**OD-5.1-07**), plus validasi larangan restore transaksi soft-deleted yang tanggalnya `< opening_balance_date` (**TR-5.1-03**).
- **File yang Terpengaruh:**
  - Baru: `src/services/supabase/supabaseTransactionService.ts`
  - Diperbarui: `src/services/supabase/mappers.ts`, `src/services/index.ts`, `src/domain/accounting/validation.ts`, `src/services/transactionService.ts`, `src/components/transactions/TransactionDialog.tsx`, `src/context/AppStateContext.tsx`
- **Risiko:**
  - Pergeseran tanggal `YYYY-MM-DD` jika melewati konversi `Date` lokal/UTC.
  - Ketidakcocokan validasi edit transaksi historis atau validasi restore pra-baseline antara `validation.ts` dan trigger `BEFORE UPDATE` di PostgreSQL.
- **Acceptance Criteria:**
  - `INCOME`, `EXPENSE`, `TRANSFER` (`create()` hanya mengirim 10 kolom non-sistem yang diizinkan), soft-delete (mengisi `deleted_at` dan `deleted_by = auth.uid()`), dan restore (membersihkan `deleted_by` & `deletion_reason`) bekerja persisten di PostgreSQL.
  - Transaksi baru ke rekening/kategori nonaktif ditolak oleh klien dan trigger DB; edit metadata transaksi historis tetap aman mempertahankan `accountId`/`categoryId` lama.
  - Restore transaksi soft-deleted ditolak di service dan DB trigger apabila akun/kategori terkait berstatus nonaktif (`is_active = false`, harus diaktifkan kembali dulu) atau apabila `transaction_date < opening_balance_date` pada rekening sumber atau tujuan yang sudah memiliki baseline saldo diketahui.
  - Edit metadata transaksi historis memeriksa preservasi relasi per kolom (`IS NOT DISTINCT FROM` membolehkan mempertahankan nilai lama, sedangkan penggantian ke akun/kategori baru yang nonaktif ditolak).
- **Cara Rollback:** Kembalikan provider `transactionService` ke `MockTransactionService`.

---

### Tahap 10 — Migrasi `AdjustmentService` + PostgreSQL RPC (`record_investment_valuation`)

- **Tujuan:** Menerapkan RPC PostgreSQL `record_investment_valuation` (`SECURITY INVOKER`, `RETURNS public.account_adjustments`, `SELECT ... FOR UPDATE` pada `accounts`, batas tanggal `>` dan `<=` konsisten dengan `calculations.ts`), mengimplementasikan `SupabaseAccountAdjustmentService` (di mana `VALUATION` memanggil RPC dan `CORRECTION` memakai direct `INSERT` ke `account_adjustments` dengan seluruh validasi ditegakkan oleh `BEFORE INSERT` trigger, `amount_delta <> 0`, `note` wajib sesuai **OD-5.1-03**, dan RLS — tanpa RPC khusus untuk `CORRECTION` di V1), serta memensiunkan `softDelete()` dan field `deletedAt` pada `AccountAdjustment` sesuai kebijakan append-only **OD-5.1-04**.
- **File yang Terpengaruh:**
  - Supabase Cloud SQL Editor: fungsi RPC `record_investment_valuation` (`RETURNS public.account_adjustments`) + `GRANT EXECUTE` kepada `authenticated`
  - Baru: `src/services/supabase/supabaseAdjustmentService.ts`
  - Diperbarui: `src/services/supabase/mappers.ts`, `src/types/account.ts`, `src/services/adjustmentService.ts`, `src/services/index.ts`, `src/services/__tests__/services.test.ts`
- **Risiko:** Perbedaan hasil preview lokal vs RPC server saat ada transaksi bersamaan, atau penyesuaian unit test karena `softDelete()` adjustment dipensiunkan.
- **Acceptance Criteria:**
  - Valuasi menghitung `previous_value` historis (`<= effective_date`) dan `amount_delta` (`<> 0`) atomik di server serta mengembalikan row `public.account_adjustments` (`INSERT` hanya menggunakan 7 kolom non-sistem `account_id, adjustment_type, amount_delta, effective_date, previous_value, new_value, note`).
  - `CORRECTION` berhasil dicatat via direct `INSERT` dengan validasi `BEFORE INSERT` trigger (`note` wajib, `amount_delta <> 0`, baseline diketahui).
  - Backdated valuation (`hasSubsequentEntries = true` untuk `> effective_date`) ditolak keras baik lewat RPC maupun direct PostgREST `INSERT` (**OD-5.1-05**).
  - Adjustment bersifat append-only (koreksi memakai entri baru, tanpa hapus histori).
- **Cara Rollback:** Kembalikan provider `adjustmentService` ke `MockAccountAdjustmentService`.

---

### Tahap 11 — Multi-User Integration, Concurrency, & Auth Verification

- **Tujuan:** Menguji penuh aplikasi secara end-to-end dengan minimal 2 akun uji berbeda di Supabase Cloud (dengan **Email Confirmation diaktifkan kembali**), meliputi seluruh skenario akuntansi A–H, pembuktian isolasi RLS lintas user, penolakan `INSERT` yang mencoba memalsukan kolom sistem, uji *concurrency* transfer berlawanan arah & transaksi vs valuasi bersamaan (**Temuan 2**), prosedur pembersihan user uji sesuai kebijakan final *Restricted User Deletion* (**TR-5.1-01**), serta seluruh siklus Auth (signup, konfirmasi, login, logout, reset password, perubahan email).
- **File yang Terpengaruh:** Perbaikan bug/error mapping jika ditemukan; opsional test integrasi terpisah yang di-skip bila env Supabase tidak tersedia.
- **Risiko:** Celah pada race condition, payload service menyertakan kolom sistem terproteksi, ganti akun di browser sama, atau pesan error database ke UI Bahasa Indonesia.
- **Acceptance Criteria:**
  - Seluruh skenario Auth, concurrency/anti-deadlock, isolasi multi-user, penolakan `INSERT` spoofing kolom sistem, dan skenario akuntansi lulus end-to-end.
  - `npm test`, `npx tsc -b --noEmit`, `npm run lint`, dan `npm run build` lulus bersih.
- **Cara Rollback:** Tahan rilis production hingga seluruh temuan diperbaiki.

---

### Tahap 12 — Deployment Frontend (Cloudflare Pages) & Production Environment

- **Tujuan:** Memisahkan Supabase Cloud **Production Project** yang baru (dengan skema, trigger, RLS, RPC terverifikasi dan Email Confirmation **aktif**), lalu men-deploy build SPA ke Cloudflare Pages.
- **File yang Terpengaruh:** Pengaturan build & env di Cloudflare Pages (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_DATA_PROVIDER=supabase`) serta Auth Site URL / Redirect URLs di Supabase Cloud Production.
- **Risiko:** Salah menghubungkan domain produksi ke project dev, atau route `/app/*` 404 tanpa fallback SPA Cloudflare Pages.
- **Acceptance Criteria:**
  - Aplikasi produksi berjalan di HTTPS, seluruh data persisten per akun terisolasi aman, dan bundle produksi bersih dari `service_role` key.
- **Cara Rollback:** Rollback deployment melalui Cloudflare Pages dashboard ke versi sebelumnya atau matikan akses signup sementara di Supabase Auth.

---

## Ringkasan Estimasi Tingkat Kesulitan & Risiko

| Tahap | Tingkat Kesulitan | Tingkat Risiko | Ketergantungan Utama |
| :--- | :--- | :--- | :--- |
| **1. Setup Supabase Cloud** | Rendah | Rendah | — |
| **2. Schema, Locking Triggers & Provisioning** | Tinggi | Tinggi | Tahap 1 |
| **3. Privileges, RLS & Security Testing** | Tinggi | Tinggi | Tahap 2 |
| **4. Supabase Client & Env** | Rendah | Rendah | Tahap 1 |
| **5. AuthContext, Isolasi Sesi & Guard** | Sedang | Sedang | Tahap 2, 3, 4 |
| **6. Service Registry & Error State** | Rendah–Sedang | Rendah | Tahap 4, 5 |
| **7. CategoryService** | Rendah | Rendah | Tahap 2, 3, 6 |
| **8. AccountService & Lifecycle Cleanup** | Sedang | Sedang | Tahap 2, 3, 6 |
| **9. TransactionService & `preservedAccountId`** | Sedang–Tinggi | Sedang–Tinggi | Tahap 7, 8 |
| **10. AdjustmentService + RPC** | Tinggi | Tinggi | Tahap 8, 9 |
| **11. Multi-User, Concurrency & Auth Testing** | Sedang–Tinggi | Tinggi | Tahap 5–10 |
| **12. Deployment Production** | Rendah–Sedang | Sedang | Tahap 11 |
