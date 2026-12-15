# Arus — Row Level Security (RLS) & Security Architecture

**Status:** Desain Terfinalisasi Step 5.2.2 (siap penulisan skrip SQL Stage 1–3; belum menjadi SQL migration)
**Target:** Supabase Cloud Auth, PostgREST, PostgreSQL RLS, Triggers, & RPC
**Prinsip Utama:** Validasi frontend (`src/domain/accounting/validation.ts`, form React) hanya berfungsi untuk UX. **RLS saja juga tidak menjamin seluruh business rules stateful atau concurrency** (seperti penguncian `opening_balance`, status aktif akun/kategori pada transaksi baru, metadata audit `deleted_by`, maupun pencegahan race condition valuasi). Keamanan Arus ditegakkan melalui kombinasi **RLS + Privileges + Composite Foreign Keys + Check/Unique Constraints + Locking Triggers + PostgreSQL RPC**.

---

## 1. Model Peran (*Role*), Privileges Eksplisit, & Proteksi Rahasia

### 1.1 Peran `anon`
- `REVOKE ALL ON TABLE public.profiles, public.accounts, public.categories, public.transactions, public.account_adjustments FROM anon;`
- `REVOKE ALL ON FUNCTION public.record_investment_valuation(uuid, numeric, date, text) FROM PUBLIC, anon;`
- Seluruh lima tabel mengaktifkan `ENABLE ROW LEVEL SECURITY` dan `FORCE ROW LEVEL SECURITY`. Tidak ada data domain yang dapat diakses tanpa JWT valid.

### 1.2 Peran `authenticated` (Privileges Eksplisit — Column-Level `INSERT` & `UPDATE`)
Privilege tabel dan fungsi untuk `authenticated` dibatasi minimal hingga **tingkat kolom untuk operasi `INSERT` maupun `UPDATE`**. Trigger `BEFORE UPDATE` yang menetapkan `updated_at := now()` **hanya berlaku pada empat tabel yang memiliki kolom `updated_at` (`profiles`, `accounts`, `categories`, `transactions`)**; tabel `account_adjustments` bersifat append-only dan **tidak memiliki kolom `updated_at`**:
- `public.profiles`: `GRANT SELECT, UPDATE (full_name) ON public.profiles TO authenticated;` (tanpa `INSERT` dan tanpa `DELETE`; melindungi `id`, `base_currency`, `created_at`, `updated_at`).
- `public.accounts`: `GRANT SELECT, INSERT (name, account_type, institution_name, opening_balance, opening_balance_date, notes), UPDATE (name, account_type, institution_name, opening_balance, opening_balance_date, is_active, notes) ON public.accounts TO authenticated;` (tanpa `DELETE`; kolom `id`, `user_id`, `currency`, `is_active` saat insert, `created_at`, `updated_at` menggunakan default/trigger server). Memegang hak `UPDATE` kolom + `SELECT` memenuhi syarat PostgreSQL agar RPC `SECURITY INVOKER` (`record_investment_valuation`) dan trigger dapat mengeksekusi `SELECT ... FOR UPDATE` pada baris `accounts`.
- `public.categories`: `GRANT SELECT, INSERT (name, category_type), UPDATE (name, is_active) ON public.categories TO authenticated;` (tanpa `DELETE`; kolom `id`, `user_id`, `is_default`, `is_active` saat insert, `created_at`, `updated_at` menggunakan default/trigger server).
- `public.transactions`: `GRANT SELECT, INSERT (transaction_type, amount, transaction_date, description, account_id, destination_account_id, category_id, payment_method, notes, source_type), UPDATE (transaction_type, amount, transaction_date, description, account_id, destination_account_id, category_id, payment_method, notes, deleted_at, deletion_reason) ON public.transactions TO authenticated;` (tanpa `DELETE`; kolom `id`, `user_id`, `created_at`, `updated_at`, `deleted_at` saat insert, `deleted_by`, `deletion_reason` saat insert ditangani default/trigger; `source_type` tidak termasuk `UPDATE`).
- `public.account_adjustments`: `GRANT SELECT, INSERT (account_id, adjustment_type, amount_delta, effective_date, previous_value, new_value, note) ON public.account_adjustments TO authenticated;` (tanpa `UPDATE`, tanpa `DELETE`, dan tidak memiliki `updated_at` — **OD-5.1-04**; kolom `id`, `user_id`, `created_at`, `created_by` ditetapkan default/trigger).
- **Kompatibilitas Kontrak Service & RLS:** Seluruh service Supabase (`create()` dan RPC `record_investment_valuation`) hanya menyertakan kolom yang diizinkan pada payload `INSERT`, sedangkan RLS `WITH CHECK` mengevaluasi kolom `user_id` (dan `created_by`) yang terisi otomatis dari `DEFAULT auth.uid()`.
- **RPC & Trigger Functions:**
  - `GRANT EXECUTE ON FUNCTION public.record_investment_valuation(uuid, numeric, date, text) TO authenticated;` (`SECURITY INVOKER`, `RETURNS public.account_adjustments`, berjalan dengan izin pemanggil dan tetap tunduk pada RLS + trigger validasi).
  - Tidak ada RPC khusus untuk `CORRECTION` pada V1 (`CORRECTION` menggunakan direct `INSERT` ke `public.account_adjustments` dengan seluruh validasi ditegakkan oleh RLS, `CHECK` constraints termasuk `amount_delta <> 0`, dan `BEFORE INSERT` trigger).
  - `REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;` (`SECURITY DEFINER SET search_path = ''`, schema-qualified names, hanya dipanggil oleh trigger `AFTER INSERT ON auth.users`).

### 1.3 `service_role` Key
- **Dilarang keras** berada di kode frontend, bundle Vite, variabel lingkungan berawalan `VITE_*`, maupun repository Git.
- Hanya boleh dipakai oleh proses backend/administrasi tepercaya (mis. prosedur terurut penghapusan user oleh admin — lihat Bagian 3.3).

---

## 2. Matriks Kebijakan RLS per Tabel (`USING` & `WITH CHECK`)

### 2.1 `profiles`

| Operasi | Peran | Kebijakan (`USING` / `WITH CHECK`) & Kontrol Tambahan |
| :--- | :--- | :--- |
| `SELECT` | `authenticated` | `USING (auth.uid() = id)` |
| `INSERT` | `authenticated` | **Ditolak (`false`)** & privilege tidak diberikan. Diisi atomik oleh trigger `handle_new_user()`. |
| `UPDATE` | `authenticated` | `USING (auth.uid() = id) WITH CHECK (auth.uid() = id)` — terbatas ke kolom `full_name`; `id`, `base_currency`, `created_at`, `updated_at` terlindungi oleh column-level privilege & `BEFORE UPDATE` trigger menetapkan `updated_at := now()`. Email dikelola di `auth.users` via `supabase.auth.updateUser()` (**OD-5.1-01**). |
| `DELETE` | `authenticated` | **Ditolak (`false`)** & privilege dicabut. |

### 2.2 `accounts`

Satu status lifecycle tunggal melalui `is_active` (**OD-5.1-02**; tidak ada `deleted_at`/`deleted_by`).

| Operasi | Peran | Kebijakan (`USING` / `WITH CHECK`) & Kontrol Tambahan |
| :--- | :--- | :--- |
| `SELECT` | `authenticated` | `USING (auth.uid() = user_id)` — mengembalikan akun aktif maupun nonaktif milik user agar histori & saldo historis tetap tampil akurat. |
| `INSERT` | `authenticated` | `WITH CHECK (auth.uid() = user_id)` — terbatas ke kolom `(name, account_type, institution_name, opening_balance, opening_balance_date, notes)` via column-level `INSERT` (`id`, `user_id`, `currency`, `is_active`, `created_at`, `updated_at` otomatis dari default/trigger server). |
| `UPDATE` | `authenticated` | `USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)` — terbatas pada kolom `(name, account_type, institution_name, opening_balance, opening_balance_date, is_active, notes)` via column-level privilege (`id`, `user_id`, `currency`, `created_at`, `updated_at` terlindungi). Trigger `BEFORE UPDATE` menetapkan `updated_at := now()`, mengizinkan inisialisasi pertama `opening_balance` dari `NULL` → diketahui (`>= 0`, termasuk `0`), mengunci perubahan lanjutan setelah baseline diketahui bila ada transaksi (aktif maupun *soft-deleted*) atau adjustment, serta mengunci `account_type` bila ada `VALUATION`. |
| `DELETE` | `authenticated` | **Ditolak (`false`)** & privilege dicabut. |

### 2.3 `categories`

| Operasi | Peran | Kebijakan (`USING` / `WITH CHECK`) & Kontrol Tambahan |
| :--- | :--- | :--- |
| `SELECT` | `authenticated` | `USING (auth.uid() = user_id)` — termasuk kategori nonaktif agar breakdown pengeluaran & filter historis tetap mempertahankan nama kategori (**OD-5.1-06**). |
| `INSERT` | `authenticated` | `WITH CHECK (auth.uid() = user_id)` — terbatas ke kolom `(name, category_type)` via column-level `INSERT` (`id`, `user_id`, `is_default`, `is_active`, `created_at`, `updated_at` otomatis dari default/trigger server); `CHECK` mengunci `category_type IN ('INCOME', 'EXPENSE')`; unique index `(user_id, category_type, lower(btrim(name)))` menolak duplikat termasuk terhadap kategori nonaktif. |
| `UPDATE` | `authenticated` | `USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)` — terbatas pada kolom `(name, is_active)` via column-level privilege (`id`, `user_id`, `category_type`, `is_default`, `created_at`, `updated_at` terlindungi). Trigger `BEFORE UPDATE` menetapkan `updated_at := now()` dan memblokir pengeditan kolom sistem/terkunci. |
| `DELETE` | `authenticated` | **Ditolak (`false`)** & privilege dicabut. |

### 2.4 `transactions`

| Operasi | Peran | Kebijakan (`USING` / `WITH CHECK`) & Kontrol Tambahan |
| :--- | :--- | :--- |
| `SELECT` | `authenticated` | `USING (auth.uid() = user_id)` — mengembalikan transaksi aktif dan soft-deleted milik user sendiri. |
| `INSERT` | `authenticated` | `WITH CHECK (auth.uid() = user_id AND deleted_at IS NULL AND deleted_by IS NULL AND deletion_reason IS NULL)` — terbatas ke kolom non-sistem `(transaction_type, amount, transaction_date, description, account_id, destination_account_id, category_id, payment_method, notes, source_type)` via column-level `INSERT` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`, `deleted_by`, `deletion_reason` ditangani default/trigger); composite FKs menjamin kepemilikan lintas tabel; trigger `BEFORE INSERT` (`IF TG_OP = 'INSERT'`) hanya membaca `NEW`, mengunci baris `accounts` berurutan `id ASC FOR UPDATE`, dan memvalidasi akun/kategori `is_active = true`. |
| `UPDATE` | `authenticated` | `USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)` — terbatas pada kolom non-audit via column-level privilege. Trigger `BEFORE UPDATE` (`ELSIF TG_OP = 'UPDATE'`) mengumpulkan UUID rekening dari `OLD` dan `NEW`, membuang `NULL`/duplikat, mengunci `accounts` berurutan `id ASC FOR UPDATE` (berlaku untuk edit, soft-delete, maupun restore), menetapkan `updated_at := now()`, memaksa `deleted_by := auth.uid()` & `deleted_at := now()` saat soft-delete (tanpa ubah isi transaksi), membersihkan `deleted_by` & `deletion_reason` saat restore, menolak edit transaksi terhapus, memeriksa preservasi relasi historis secara per kolom (`IS NOT DISTINCT FROM` mempertahankan `OLD.account_id`/`OLD.destination_account_id`/`OLD.category_id`, sedangkan `IS DISTINCT FROM` mewajibkan target baru `is_active = true` per **OD-5.1-07**), serta pada `restore` wajib memvalidasi akun dan kategori aktif (`is_active = true`, menolak restore jika ada yang nonaktif) sekaligus `transaction_date >= opening_balance_date`. |
| `DELETE` | `authenticated` | **Ditolak (`false`)** & privilege dicabut. |

### 2.5 `account_adjustments`

Append-only/immutable bagi peran `authenticated`; tidak memiliki `updated_at` maupun `deleted_at` pada skema V1.

| Operasi | Peran | Kebijakan (`USING` / `WITH CHECK`) & Kontrol Tambahan |
| :--- | :--- | :--- |
| `SELECT` | `authenticated` | `USING (auth.uid() = user_id)` |
| `INSERT` | `authenticated` | `WITH CHECK (auth.uid() = user_id AND created_by = auth.uid())` — terbatas ke kolom `(account_id, adjustment_type, amount_delta, effective_date, previous_value, new_value, note)` via column-level `INSERT` (`id`, `user_id`, `created_at`, `created_by` ditangani default/trigger), **disertai `BEFORE INSERT` trigger wajib** yang mengunci akun `FOR UPDATE`, memvalidasi `amount_delta <> 0`, `is_active = true`, `opening_balance IS NOT NULL`, `effective_date >= opening_balance_date`, dan untuk `VALUATION` menolak `hasSubsequentEntries` (`> effective_date`) serta memverifikasi/menghitung ulang `previous_value` (`<= effective_date`) & `amount_delta` server-side sehingga **jalur PostgREST langsung tidak bisa mem-bypass aturan RPC `record_investment_valuation`**. `CORRECTION` memakai jalur direct `INSERT` ini tanpa RPC khusus di V1. |
| `UPDATE` | `authenticated` | **Ditolak (`false`)** & privilege dicabut (**OD-5.1-04**). |
| `DELETE` | `authenticated` | **Ditolak (`false`)** & privilege dicabut. |

---

## 3. Pertahanan Relasional, Anti-Bypass RPC, & Kebijakan User Deletion

### 3.1 Composite Foreign Keys & `MATCH SIMPLE`
- `accounts`: `UNIQUE (user_id, id)` dirujuk oleh `(user_id, account_id)` dan `(user_id, destination_account_id) MATCH SIMPLE`.
- `categories`: `UNIQUE (user_id, id, category_type)` dirujuk oleh `(user_id, category_id, transaction_type) MATCH SIMPLE`.
- `chk_tx_shape` mewajibkan `category_id IS NULL` pada `TRANSFER` (sehingga `MATCH SIMPLE` melewati FK kategori) dan `category_id IS NOT NULL` pada `INCOME`/`EXPENSE` (sehingga seluruh 3 kolom diperiksa untuk menjamin user ownership dan kecocokan tipe kategori).

### 3.2 Konsistensi RPC `SECURITY INVOKER` vs Direct PostgREST
- `record_investment_valuation` memakai `SECURITY INVOKER` dengan **`RETURNS public.account_adjustments`** sehingga tetap dievaluasi dengan izin `authenticated` dan RLS milik pemanggil.
- `CORRECTION` dibuat langsung melalui direct `INSERT` ke `public.account_adjustments` (tidak ada RPC khusus `CORRECTION` di V1).
- Karena `authenticated` memerlukan column-level `GRANT INSERT` pada `account_adjustments`, aturan `VALUATION` dan `CORRECTION` (`amount_delta <> 0`, `note` wajib pada `CORRECTION`, `is_active = true`, baseline diketahui, `effective_date >= opening_balance_date`, penolakan `hasSubsequentEntries` dengan batas `>` dan perhitungan `previous_value` dengan batas `<=` selaras `calculations.ts`) **juga ditegakkan di `BEFORE INSERT` trigger pada `account_adjustments`**. Dengan demikian, memanggil RPC maupun `POST /rest/v1/account_adjustments` secara langsung keduanya melewati pertahanan yang identik.

### 3.3 Kebijakan Penghapusan User (**Restricted User Deletion — FINAL & Disetujui V1**)
- `profiles.id -> auth.users(id)` menggunakan **`ON DELETE CASCADE`**.
- Seluruh FK domain yang mereferensikan `profiles(id)` (`accounts`, `categories`, `transactions`, `account_adjustments`), relasi antar-tabel keuangan (`transactions` → `accounts`/`categories`, `account_adjustments` → `accounts`), dan FK aktor audit (`transactions.deleted_by`, `account_adjustments.created_by` → `auth.users(id)`) menggunakan **`ON DELETE RESTRICT`** sehingga penghapusan user tidak memicu konflik cascade-vs-restrict maupun kehilangan histori ledger secara diam-diam.
- **Keputusan FINAL V1:** *Restricted User Deletion* disetujui untuk V1; penghapusan user berdata dilakukan lewat prosedur admin terurut (`account_adjustments -> transactions -> categories -> accounts -> profiles -> auth.users`). Fitur *self-service user deletion* tetap menjadi kebutuhan pasca-V1 (`OD-5.1-09`).

---

## 4. Matriks Skenario Ancaman (Klien Dimodifikasi / Akses API Langsung)

| Skenario Manipulasi di Luar UI | Lapisan Pertahanan Backend |
| :--- | :--- |
| Request tanpa JWT (`anon`) ke tabel atau RPC | `REVOKE ALL FROM anon` + RLS (`42501 insufficient_privilege`). |
| User A mengirim `user_id = User B` atau UUID `account_id`/`category_id` milik User B | RLS `WITH CHECK` + Composite FK `(user_id, account_id)` / `(user_id, category_id, transaction_type)`. |
| Klien mengirim `deleted_at` + `deleted_by = NULL` atau memalsukan `deleted_by = User B` | `chk_tx_deleted_metadata` + Trigger `BEFORE UPDATE` memaksa `deleted_by := auth.uid()` dan `deleted_at := now()`. |
| Klien mengirim `UPDATE` untuk mengubah nominal transaksi saat melakukan soft-delete atau saat transaksi terhapus | Trigger `BEFORE UPDATE` pada `transactions` menolak perubahan isi transaksi selama transisi delete atau saat `OLD.deleted_at IS NOT NULL`. |
| Klien mencoba `INSERT` memalsukan kolom sistem (`id`, `user_id`, `currency`, `is_default`, `is_active` saat buat akun/kategori, `created_at`, `updated_at`, `created_by`, `deleted_at`, `deleted_by`) | Column-level `INSERT` privilege menolak request di level PostgREST/PostgreSQL (`42501`), sehingga klien hanya dapat mengisi kolom input bisnis yang sah. |
| Klien mencoba `PATCH` kolom terproteksi (`id`, `user_id`, `currency`, `category_type`, `is_default`, `source_type`, `created_at`, `updated_at`, `deleted_by`) | Column-level `UPDATE` privilege menolak di level PostgREST/PostgreSQL (`42501`), diperkuat trigger server. |
| Klien memanggil `POST /rest/v1/account_adjustments` langsung dengan `VALUATION` backdated atau `amount_delta` palsu | `BEFORE INSERT` trigger pada `account_adjustments` mengunci akun `FOR UPDATE`, menolak `hasSubsequentEntries`, dan menghitung/memverifikasi `previous_value` & `amount_delta` server-side. |
| Dua request `TRANSFER` berlawanan arah atau transaksi + valuasi bersamaan | Protokol locking bersama (`TG_OP`-aware `SELECT ... FROM public.accounts ... ORDER BY id ASC FOR UPDATE`) pada semua mutasi ledger mencegah race condition & deadlock. |
| Mengubah `opening_balance` yang sudah diketahui ketika ada transaksi *soft-deleted*, atau me-restore transaksi sebelum `opening_balance_date` | Trigger `accounts` mengunci perubahan lanjutan setelah baseline diketahui bila ada histori aktif maupun *soft-deleted*; trigger `restore` menolak transaksi dengan `transaction_date < opening_balance_date`. |
| Klien mengirim HTTP `DELETE` atau `PATCH` ke `account_adjustments` | Privilege `UPDATE`/`DELETE` dicabut & tidak ada policy yang mengizinkan. |

---

## 5. Isolasi Sesi Frontend & Batasan V1

- **Isolasi Sesi:** `AuthContext` memantau `supabase.auth.onAuthStateChange`. Saat `SIGNED_OUT` atau `session.user.id` berubah, `AppStateContext` wajib langsung mengosongkan seluruh state memori dan tidak pernah menyimpan ledger ke `localStorage`.
- **Batasan V1:** Tidak ada tabel Gmail maupun token OAuth dalam skema V1.
