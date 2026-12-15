# Arus — Database Schema & Accounting Integrity Design

**Status:** Desain Terfinalisasi Step 5.2.2 (siap penulisan skrip SQL Stage 1–3; belum menjadi SQL migration)
**Target:** Supabase Cloud PostgreSQL (tanpa Docker / database lokal)
**Referensi Kode Aktual:** Checkpoint `main` (`6db359d`), `src/types/*`, `src/domain/accounting/*`, `src/services/*`

---

## 1. Konvensi Desain & Ruang Lingkup V1

- **Primary Key:** Seluruh tabel inti menggunakan `UUID` (`gen_random_uuid()` pada tabel domain; `profiles.id` merujuk `auth.users(id)`).
- **Nilai Uang:** Seluruh nominal uang menggunakan `NUMERIC(20,2)` (desimal eksak, bukan `REAL`/`DOUBLE PRECISION`). Di frontend, perhitungan agregasi menggunakan integer sen (`BigInt` skala 100 di `src/domain/accounting/calculations.ts`), dengan batas aman JavaScript `MAX_SAFE_MONETARY_AMOUNT = 90_071_992_547_409.91`.
- **Tanggal & Waktu:** Tanggal efektif transaksi/penyesuaian dan tanggal saldo awal memakai `DATE` (`YYYY-MM-DD`, bebas pergeseran timezone UTC). Audit timestamp memakai `TIMESTAMPTZ`.
- **Mata Uang V1:** Seluruh akun dan profil dikunci pada `'IDR'` (`CHAR(3)`). Multi-currency ditunda ke fase berikutnya.
- **Tipe Rekening V1:** Hanya aset (`CASH`, `BANK`, `E_WALLET`, `INVESTMENT`, `OTHER`). Kartu kredit, pinjaman, dan liabilitas berada di luar scope V1.
- **Tipe Kolom Kategorikal (V1):** Seluruh kolom bertipe enum domain (`account_type`, `category_type`, `transaction_type`, `source_type`, `adjustment_type`) menggunakan **`TEXT` + `CHECK` constraint** (bukan PostgreSQL `CREATE TYPE ... AS ENUM`) untuk fleksibilitas evolusi skema tanpa lock migrasi ENUM.
- **Ruang Lingkup Tabel V1:** Hanya **lima tabel inti**: `profiles`, `accounts`, `categories`, `transactions`, dan `account_adjustments`.
- **Batas Integrasi Gmail V1:** Tidak ada tabel Gmail (`email_connections`, `transaction_sources`, `processing_logs`), tidak ada kolom `email_connection_id` pada `transactions`, dan tidak ada penyimpanan OAuth token pada scope V1 ini. Relasi Gmail akan ditambahkan pada fase integrasi berikutnya.

---

## 2. Desain Lima Tabel Inti

### 2.1 `profiles`

Menyimpan profil aplikasi per pengguna 1:1 dengan `auth.users` pada Supabase Auth. Sesuai **OD-5.1-01**, email dikelola secara kanonik oleh Supabase Auth (`auth.users.email`) dan tidak diduplikasi di `profiles`.

| Kolom | Tipe PostgreSQL | Nullability | Default | Keterangan & Aturan |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | — | **PK**, **FK** -> `auth.users(id) ON DELETE CASCADE` |
| `full_name` | `TEXT` | `NULL` | `NULL` | Nama tampilan pengguna (`CHECK (full_name IS NULL OR char_length(btrim(full_name)) >= 2)`) |
| `base_currency` | `CHAR(3)` | `NOT NULL` | `'IDR'` | Mata uang dasar profil (`CHECK (base_currency = 'IDR')` pada V1) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Waktu pembuatan profil |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Waktu pembaruan terakhir |

- **Primary Key:** `PRIMARY KEY (id)`
- **Foreign Key:** `FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE`
- **Unique Constraint:** Implisit dari PK `id`
- **Check Constraint:**
  - `chk_profiles_base_currency`: `base_currency = 'IDR'`
  - `chk_profiles_full_name`: `full_name IS NULL OR char_length(btrim(full_name)) >= 2`
- **Index:** PK index pada `(id)` untuk lookup `auth.uid() = id`.
- **Hubungan & Penggantian Email:** `profiles` berelasi 1:1 dengan `auth.users`. Penggantian email di `SettingsPage` memanggil `supabase.auth.updateUser({ email })`.

---

### 2.2 `accounts`

Menyimpan rekening/wadah aset milik pengguna. Sesuai **OD-5.1-02**, V1 menggunakan **satu status lifecycle tunggal** melalui `is_active` (`true` = aktif, `false` = nonaktif) tanpa status arsip kedua via `deleted_at`/`deleted_by`.

| Kolom | Tipe PostgreSQL | Nullability | Default | Keterangan & Aturan |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `user_id` | `UUID` | `NOT NULL` | `auth.uid()` | **FK** -> `public.profiles(id) ON DELETE RESTRICT` *(lihat Bagian 3)* |
| `name` | `TEXT` | `NOT NULL` | — | Nama rekening (wajib non-kosong setelah `btrim`) |
| `account_type` | `TEXT` | `NOT NULL` | — | `CASH`, `BANK`, `E_WALLET`, `INVESTMENT`, `OTHER` |
| `institution_name` | `TEXT` | `NULL` | `NULL` | Nama bank/platform (opsional) |
| `currency` | `CHAR(3)` | `NOT NULL` | `'IDR'` | Dikunci `'IDR'` pada V1 |
| `opening_balance` | `NUMERIC(20,2)` | `NULL` | `NULL` | `NULL` = belum diketahui; `0` = diketahui nol (`>= 0`) |
| `opening_balance_date` | `DATE` | `NULL` | `NULL` | Wajib terisi jika dan hanya jika `opening_balance IS NOT NULL` |
| `is_active` | `BOOLEAN` | `NOT NULL` | `true` | Status tunggal aktif/nonaktif (`false` = nonaktif, histori tetap utuh) |
| `notes` | `TEXT` | `NULL` | `NULL` | Catatan rekening |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Audit waktu buat |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Audit waktu ubah |

- **Primary Key:** `PRIMARY KEY (id)`
- **Foreign Key:** `fk_accounts_user`: `FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT`
- **Unique Constraint:** `uq_accounts_user_id`: `UNIQUE (user_id, id)` — urutan kolom `(user_id, id)` ditargetkan langsung oleh composite FK di `transactions` dan `account_adjustments`.
- **Check Constraint:**
  - `chk_accounts_name_nonempty`: `char_length(btrim(name)) > 0`
  - `chk_accounts_type`: `account_type IN ('CASH', 'BANK', 'E_WALLET', 'INVESTMENT', 'OTHER')`
  - `chk_accounts_currency`: `currency = 'IDR'`
  - `chk_accounts_opening_non_negative`: `opening_balance IS NULL OR opening_balance >= 0`
  - `chk_accounts_opening_pair`: `(opening_balance IS NULL) = (opening_balance_date IS NULL)`
- **Index:**
  - `idx_accounts_user_active`: `(user_id, is_active, created_at)`
  - Unique index implisit pada `(user_id, id)`
- **Penyelarasan Kode Frontend (`archive()` & `deletedAt`):** Pada `src/services/accountService.ts` dan `src/types/account.ts`, masih terdapat method `archive()` (`@deprecated`) dan field `deletedAt`/`deletedBy` yang selalu `null`. Pada migrasi **Step 5.2**, `archive()` serta ketergantungan `deletedAt` pada `Account` diselaraskan/pensiunkan ke satu lifecycle `isActive`.

---

### 2.3 `categories`

Menyimpan kategori `INCOME` dan `EXPENSE` milik pengguna.

| Kolom | Tipe PostgreSQL | Nullability | Default | Keterangan & Aturan |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `user_id` | `UUID` | `NOT NULL` | `auth.uid()` | **FK** -> `public.profiles(id) ON DELETE RESTRICT` *(lihat Bagian 3)* |
| `name` | `TEXT` | `NOT NULL` | — | Nama kategori (wajib non-kosong setelah `btrim`) |
| `category_type` | `TEXT` | `NOT NULL` | — | Hanya `'INCOME'` atau `'EXPENSE'` (tidak ada `'TRANSFER'`) |
| `is_default` | `BOOLEAN` | `NOT NULL` | `false` | Penanda 6 kategori bawaan hasil provisioning |
| `is_active` | `BOOLEAN` | `NOT NULL` | `true` | Nonaktif menyembunyikan dari transaksi baru tanpa memutus histori |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Audit waktu buat |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Audit waktu ubah |

- **Primary Key:** `PRIMARY KEY (id)`
- **Foreign Key:** `fk_categories_user`: `FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT`
- **Unique Constraint / Unique Index:**
  - `uq_categories_user_id_type`: `UNIQUE (user_id, id, category_type)` — urutan kolom `(user_id, id, category_type)` ditargetkan langsung oleh composite FK `transactions(user_id, category_id, transaction_type)`.
  - `uq_categories_unique_name_ci`: `UNIQUE` index pada `(user_id, category_type, lower(btrim(name)))` mencakup **seluruh kategori (aktif maupun nonaktif)** sesuai **OD-5.1-06**.
- **Check Constraint:**
  - `chk_categories_name_nonempty`: `char_length(btrim(name)) > 0`
  - `chk_categories_type`: `category_type IN ('INCOME', 'EXPENSE')`
- **Index:** `idx_categories_user_type_active`: `(user_id, category_type, is_active)`
- **Seed Bawaan (`is_default = true`):** 6 kategori awal setiap pengguna baru merujuk definisi kanonik `INITIAL_MOCK_CATEGORIES` pada `src/data/mockData.ts` (`INCOME`: `Gaji`, `Pendapatan Lepas`; `EXPENSE`: `Makanan & Minuman`, `Transportasi`, `Belanja`, `Tagihan`). Pemilik boleh me-rename dan menonaktifkan kategori bawaan, namun tidak dapat menghapus permanen (**OD-5.1-06**).

---

### 2.4 `transactions`

Menyimpan ledger transaksi `INCOME`, `EXPENSE`, dan `TRANSFER` (satu baris untuk kedua sisi transfer). Kolom `email_connection_id` **dihapus dari skema V1** dan akan ditambahkan bersama tabel integrasi Gmail pada fase mendatang.

| Kolom | Tipe PostgreSQL | Nullability | Default | Keterangan & Aturan |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `user_id` | `UUID` | `NOT NULL` | `auth.uid()` | **FK** -> `public.profiles(id) ON DELETE RESTRICT` |
| `transaction_type` | `TEXT` | `NOT NULL` | — | `'INCOME'`, `'EXPENSE'`, atau `'TRANSFER'` |
| `amount` | `NUMERIC(20,2)` | `NOT NULL` | — | Selalu positif (`> 0`) |
| `transaction_date` | `DATE` | `NOT NULL` | — | Tanggal efektif transaksi (`YYYY-MM-DD`) |
| `description` | `TEXT` | `NOT NULL` | — | Deskripsi transaksi (`btrim` non-kosong) |
| `account_id` | `UUID` | `NOT NULL` | — | `INCOME`: penerima; `EXPENSE`: pembayar; `TRANSFER`: rekening asal |
| `destination_account_id` | `UUID` | `NULL` | `NULL` | Wajib & berbeda dari `account_id` untuk `TRANSFER`; `NULL` untuk `INCOME`/`EXPENSE` |
| `category_id` | `UUID` | `NULL` | `NULL` | Wajib untuk `INCOME`/`EXPENSE`; `NULL` untuk `TRANSFER` |
| `payment_method` | `TEXT` | `NULL` | `NULL` | Opsional (mis. Transfer Bank, QRIS, Tunai) |
| `notes` | `TEXT` | `NULL` | `NULL` | Catatan tambahan |
| `source_type` | `TEXT` | `NOT NULL` | `'MANUAL'` | `'MANUAL'`, `'GMAIL'`, `'CSV'`, `'IMPORT'` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Audit waktu buat (dikunci server) |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Audit waktu ubah (diisi server) |
| `deleted_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Timestamp soft-delete (diisi/dibersihkan server) |
| `deleted_by` | `UUID` | `NULL` | `NULL` | **FK** -> `auth.users(id) ON DELETE RESTRICT` (wajib terisi saat `deleted_at IS NOT NULL`) |
| `deletion_reason` | `TEXT` | `NULL` | `NULL` | Alasan soft-delete (hanya boleh terisi saat `deleted_at IS NOT NULL`) |

- **Primary Key:** `PRIMARY KEY (id)`
- **Foreign Key (Kepemilikan Lintas Tabel):**
  - `fk_transactions_user`: `FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT`
  - `fk_transactions_account`: `FOREIGN KEY (user_id, account_id) REFERENCES public.accounts(user_id, id) ON DELETE RESTRICT`
  - `fk_transactions_dest_account`: `FOREIGN KEY (user_id, destination_account_id) REFERENCES public.accounts(user_id, id) MATCH SIMPLE ON DELETE RESTRICT`
  - `fk_transactions_category`: `FOREIGN KEY (user_id, category_id, transaction_type) REFERENCES public.categories(user_id, id, category_type) MATCH SIMPLE ON DELETE RESTRICT`
  - `fk_transactions_deleted_by`: `FOREIGN KEY (deleted_by) REFERENCES auth.users(id) ON DELETE RESTRICT`
- **Check Constraint:**
  - `chk_tx_type`: `transaction_type IN ('INCOME', 'EXPENSE', 'TRANSFER')`
  - `chk_tx_amount_positive`: `amount > 0`
  - `chk_tx_description_nonempty`: `char_length(btrim(description)) > 0`
  - `chk_tx_source_type`: `source_type IN ('MANUAL', 'GMAIL', 'CSV', 'IMPORT')`
  - `chk_tx_shape`:
    ```text
    (
      transaction_type = 'TRANSFER'
      AND destination_account_id IS NOT NULL
      AND destination_account_id <> account_id
      AND category_id IS NULL
    ) OR (
      transaction_type IN ('INCOME', 'EXPENSE')
      AND destination_account_id IS NULL
      AND category_id IS NOT NULL
    )
    ```
  - `chk_tx_deleted_metadata` (**Koreksi Audit Temuan 3**):
    ```text
    (
      deleted_at IS NULL
      AND deleted_by IS NULL
      AND deletion_reason IS NULL
    ) OR (
      deleted_at IS NOT NULL
      AND deleted_by IS NOT NULL
    )
    ```
    *Catatan:* Menjamin transaksi aktif selalu memiliki `deleted_at = NULL`, `deleted_by = NULL`, dan `deletion_reason = NULL`; sedangkan transaksi terhapus wajib memiliki `deleted_at IS NOT NULL` sekaligus `deleted_by IS NOT NULL` (diisi `auth.uid()` oleh trigger server).
- **Index:**
  - `idx_tx_user_date_active`: `(user_id, transaction_date DESC, created_at DESC)` `WHERE deleted_at IS NULL`
  - `idx_tx_user_account_date`: `(user_id, account_id, transaction_date)` `WHERE deleted_at IS NULL`
  - `idx_tx_user_dest_date`: `(user_id, destination_account_id, transaction_date)` `WHERE deleted_at IS NULL AND destination_account_id IS NOT NULL`
  - `idx_tx_user_category_date`: `(user_id, category_id, transaction_date)` `WHERE deleted_at IS NULL AND category_id IS NOT NULL`

---

### 2.5 `account_adjustments`

Menyimpan penyesuaian valuasi investasi (`VALUATION`) dan koreksi saldo (`CORRECTION`).

- **Keputusan Temuan 5 — Penghapusan `deleted_at` dari V1:** Sesuai **OD-5.1-04**, penyesuaian historis bersifat **append-only / immutable** bagi pengguna normal dan tidak boleh dihapus secara normal (koreksi dilakukan dengan membuat entri adjustment pembalik atau `CORRECTION` baru). Oleh karena itu, kolom `deleted_at` **dihapus dari desain V1 `account_adjustments`** agar tidak menimbulkan ambiguitas siapa yang berhak mengubahnya, menyederhanakan index, serta menutup celah inkonsistensi audit trail. Pada migrasi **Step 5.2**, method `softDelete()` di `src/services/adjustmentService.ts` dan field `deletedAt` pada `AccountAdjustment` harus dibatasi/pensiunkan sesuai mekanisme append-only.

| Kolom | Tipe PostgreSQL | Nullability | Default | Keterangan & Aturan |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `user_id` | `UUID` | `NOT NULL` | `auth.uid()` | **FK** -> `public.profiles(id) ON DELETE RESTRICT` |
| `account_id` | `UUID` | `NOT NULL` | — | **FK** komposit `(user_id, account_id)` -> `public.accounts(user_id, id) ON DELETE RESTRICT` |
| `adjustment_type` | `TEXT` | `NOT NULL` | — | `'VALUATION'` atau `'CORRECTION'` |
| `amount_delta` | `NUMERIC(20,2)` | `NOT NULL` | — | Nilai bertanda (`signed`, wajib `<> 0`): positif menambah saldo, negatif mengurangi saldo |
| `effective_date` | `DATE` | `NOT NULL` | — | Tanggal efektif penyesuaian (`YYYY-MM-DD`) |
| `previous_value` | `NUMERIC(20,2)` | `NULL` | `NULL` | Wajib pada `VALUATION`; opsional/audit pada `CORRECTION` |
| `new_value` | `NUMERIC(20,2)` | `NULL` | `NULL` | Wajib `>= 0` pada `VALUATION`; opsional/audit pada `CORRECTION` |
| `note` | `TEXT` | `NULL` | `NULL` | **Wajib diisi** pada `CORRECTION`; opsional pada `VALUATION` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Audit waktu buat (dikunci server) |
| `created_by` | `UUID` | `NOT NULL` | `auth.uid()` | **FK** -> `auth.users(id) ON DELETE RESTRICT` (dikunci server) |

- **Primary Key:** `PRIMARY KEY (id)`
- **Foreign Key:**
  - `fk_adj_user`: `FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT`
  - `fk_adj_account`: `FOREIGN KEY (user_id, account_id) REFERENCES public.accounts(user_id, id) ON DELETE RESTRICT`
  - `fk_adj_created_by`: `FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE RESTRICT`
- **Check Constraint:**
  - `chk_adj_type`: `adjustment_type IN ('VALUATION', 'CORRECTION')`
  - `chk_adj_amount_nonzero`: `amount_delta <> 0` *(berlaku untuk `VALUATION` maupun `CORRECTION`, mencegah entri penyesuaian no-op bernilai nol)*
  - `chk_adj_valuation_values`: `adjustment_type <> 'VALUATION' OR (previous_value IS NOT NULL AND new_value IS NOT NULL AND new_value >= 0)`
  - `chk_adj_correction_note`: `adjustment_type <> 'CORRECTION' OR char_length(btrim(coalesce(note, ''))) > 0` (**OD-5.1-03**)
- **Index:**
  - `idx_adj_user_account_date`: `(user_id, account_id, effective_date)`
- **Mekanisme Penulisan (`VALUATION` vs `CORRECTION`):**
  - `VALUATION` diproses melalui RPC `public.record_investment_valuation(...)` (`SECURITY INVOKER`, `RETURNS public.account_adjustments`), tetap dibentengi oleh `BEFORE INSERT` trigger pada `account_adjustments`.
  - `CORRECTION` dibuat melalui **direct `INSERT` ke `account_adjustments`** (tanpa RPC khusus untuk `CORRECTION` pada V1), dengan seluruh validasi tetap ditegakkan oleh RLS, `CHECK` constraints (`amount_delta <> 0`, `note` wajib), dan `BEFORE INSERT` trigger.
- **Dampak `CORRECTION` & `VALUATION` (OD-5.1-03):**
  - `CORRECTION` dapat diterapkan ke seluruh tipe rekening aset V1 (`CASH`, `BANK`, `E_WALLET`, `INVESTMENT`, `OTHER`) selama baseline saldo diketahui (`opening_balance IS NOT NULL` dan `effective_date >= opening_balance_date`).
  - `VALUATION` hanya untuk rekening `INVESTMENT` aktif dengan baseline diketahui.
  - Keduanya mengubah saldo rekening dan `Total aset / Total aset diketahui`, namun **tidak** memengaruhi `Income`, `Expense`, `Net Cash Flow`, `Savings Rate`, maupun `Expense Breakdown`.

---

## 3. Kebijakan User Deletion & Resolusi Konflik FK (Temuan 1)

### Analisis Konflik Sebelumnya
Pada rancangan sebelumnya, terdapat kontradiksi PostgreSQL: jika `accounts`, `categories`, `transactions`, dan `account_adjustments` memakai `ON DELETE CASCADE` terhadap `profiles`, sedangkan composite FKs antar-tabel (`transactions -> accounts/categories`, `account_adjustments -> accounts`) dan `fk_adj_created_by -> auth.users(id)` memakai `ON DELETE RESTRICT`, maka penghapusan user di `auth.users` akan **gagal dengan pelanggaran FK** apabila PostgreSQL menghapus induk (`accounts`/`categories`/`auth.users`) sebelum atau bersama anak (`transactions`/`account_adjustments`).

### Keputusan Teknis V1 — **Restricted User Deletion (FINAL & Disetujui untuk V1)**
- **Aturan FK Eksplisit:**
  - `profiles.id -> auth.users(id)`: **`ON DELETE CASCADE`**.
  - Seluruh FK domain yang mereferensikan `profiles` (`accounts.user_id`, `categories.user_id`, `transactions.user_id`, `account_adjustments.user_id`), relasi antar-tabel keuangan (`transactions` → `accounts`/`categories`, `account_adjustments` → `accounts`), dan FK audit (`transactions.deleted_by`, `account_adjustments.created_by` → `auth.users(id)`): **`ON DELETE RESTRICT`**.
- **Kebijakan V1 (FINAL):** Penghapusan akun pengguna secara langsung (`DELETE FROM auth.users` atau lewat UI) **dibatasi/tidak didukung pada V1** dan kebijakan *Restricted User Deletion* ini telah **disetujui final untuk V1**. `profiles.id -> auth.users(id)` hanya terhapus otomatis oleh cascade jika akun belum memiliki baris domain anak (mis. saat rollback signup atau akun kosong). Fitur penghapusan akun mandiri (*self-service deletion*) ditetapkan sebagai **kebutuhan pasca-V1**.
- **Konsekuensi & Prosedur Penghapusan Terkendali (Jika Diperlukan di Masa Depan):**
  - Menghapus user uji/akun produksi yang sudah memiliki data transaksi/adjustment **tidak** boleh mengandalkan cascade otomatis dari `auth.users`, melainkan wajib melalui **prosedur/RPC admin terurut** (di backend/SQL Editor) dalam satu transaksi atomik:
    1. Hapus `account_adjustments` milik user (`WHERE user_id = target_id`).
    2. Hapus `transactions` milik user (`WHERE user_id = target_id`).
    3. Hapus `categories` milik user (`WHERE user_id = target_id`).
    4. Hapus `accounts` milik user (`WHERE user_id = target_id`).
    5. Hapus `profiles` (`WHERE id = target_id`), lalu hapus baris `auth.users(target_id)`.
  - **Keuntungan:** Nol risiko penghapusan data ledger secara tidak sengaja lewat *cascade*, sekaligus menjaga konsistensi penuh dengan `ON DELETE RESTRICT` pada seluruh relasi keuangan dan jejak audit (`created_by`, `deleted_by`).
  - *Status Kebijakan (`OD-5.1-09` — Ditunda ke Pasca-V1):* Kebijakan *Restricted User Deletion* telah **disetujui final untuk V1**. Fitur *self-service account deletion* tetap menjadi kebutuhan pasca-V1 (yang kelak diimplementasikan lewat Edge Function/RPC penghapusan terurut sebelum menghapus baris `auth.users`).

---

## 4. Protokol Concurrency & Row Locking Bersama (Temuan 2)

Di bawah isolasi default PostgreSQL (`READ COMMITTED`), mengunci `accounts` hanya di dalam RPC `record_investment_valuation` **tidak cukup** apabila operasi `INSERT/UPDATE/soft-delete/restore` pada `transactions` atau `account_adjustments` tidak ikut mengunci baris `accounts` yang sama. Tanpa locking bersama, transaksi paralel dapat menyisipkan entri mundur tepat setelah RPC memeriksa `hasSubsequentEntries`, atau memodifikasi `opening_balance` bersamaan dengan pencatatan transaksi baru.

### Mekanisme Locking Bersama di Semua Operasi Ledger
1. **Setiap mutasi yang memengaruhi ledger atau metadata saldo akun wajib mengunci baris `public.accounts` target dengan `SELECT ... FOR UPDATE` dalam transaksi database yang sama** sebelum melakukan validasi atau perubahan baris:
   - **RPC `record_investment_valuation` (`VALUATION`, `RETURNS public.account_adjustments`):** Mengunci `(user_id, account_id)` `FOR UPDATE`, memeriksa status aktif & baseline, menghitung `previous_value` (rentang tanggal `opening_balance_date <= date <= effective_date`) dan `hasSubsequentEntries` (`date > effective_date`) secara konsisten dengan `src/domain/accounting/calculations.ts`, lalu melakukan `INSERT` ke `account_adjustments` dan mengembalikan baris `public.account_adjustments` yang tercipta.
   - **Trigger `BEFORE INSERT` pada `account_adjustments` (`VALUATION` & `CORRECTION`):** Mengunci `(user_id, NEW.account_id)` `FOR UPDATE` sebelum memverifikasi `is_active = true`, `opening_balance IS NOT NULL`, `effective_date >= opening_balance_date`, dan (khusus `VALUATION`) memverifikasi tidak ada subsequent entries serta kesesuaian `previous_value` & `amount_delta`.
   - **Trigger `BEFORE INSERT / UPDATE` pada `transactions` (`TG_OP` Branching untuk `INCOME`, `EXPENSE`, `TRANSFER`, Soft-Delete, & Restore):**
     - **Pada jalur `INSERT` (`IF TG_OP = 'INSERT'`):** Hanya mengambil UUID rekening dari **`NEW`** (`NEW.account_id`, `NEW.destination_account_id`). **Dilarang mengakses `OLD` pada jalur `INSERT`**.
     - **Pada jalur `UPDATE` (`ELSIF TG_OP = 'UPDATE'`):** Mengumpulkan seluruh UUID rekening dari **`OLD` dan `NEW`** (`OLD.account_id`, `OLD.destination_account_id`, `NEW.account_id`, `NEW.destination_account_id`), mencakup edit biasa, pemindahan rekening, **soft-delete**, maupun **restore**.
     - **Normalisasi & Pengurutan Deterministik Anti-Deadlock:** Nilai `NULL` dan UUID duplikat dihilangkan (`SELECT DISTINCT acct_id ... WHERE acct_id IS NOT NULL ORDER BY acct_id ASC`), lalu seluruh baris target dikunci dalam satu langkah berurutan (`PERFORM 1 FROM public.accounts WHERE user_id = NEW.user_id AND id = ANY(v_sorted_ids) ORDER BY id ASC FOR UPDATE`). Pengurutan `id ASC` menjamin dua transfer berlawanan arah bersamaan (mis. `BCA -> Jago` dan `Jago -> BCA`) selalu mengunci dalam urutan identik sehingga mencegah *circular-wait deadlock*.
   - **Trigger `BEFORE UPDATE` pada `accounts` (`opening_balance`, `opening_balance_date`, `account_type`, `is_active`):** Row `accounts` sudah dikunci otomatis oleh `UPDATE` PostgreSQL itu sendiri sebelum trigger memeriksa tabel `transactions` dan `account_adjustments`.
2. **Efek Perlindungan:** Karena seluruh jalur penulisan — baik via RPC maupun via `INSERT/UPDATE` PostgREST langsung — melalui kunci `FOR UPDATE` pada baris `public.accounts`, dua operasi pada rekening yang sama berjalan **serial secara atomik**.

---

## 5. Konsistensi Audit Metadata, Opening Balance vs Soft-Deleted, & Trigger Lainnya (Temuan 3, 4, & 6)

### 5.1 Konsistensi Audit Metadata `transactions` (Temuan 3)
Trigger `BEFORE INSERT / UPDATE` pada `transactions` menegakkan secara ketat di server (mengabaikan nilai spoofing dari klien):
- **`INSERT`:** Menetapkan `NEW.created_at := now()`, `NEW.updated_at := now()`, `NEW.deleted_at := NULL`, `NEW.deleted_by := NULL`, `NEW.deletion_reason := NULL`, serta memastikan `auth.uid() IS NOT NULL` (saat dipanggil dari sesi klien) atau `NEW.user_id = auth.uid()`.
- **`UPDATE` Umum (Edit Transaksi Aktif & Preservasi Per Kolom):**
  - Mengunci `NEW.id := OLD.id`, `NEW.user_id := OLD.user_id`, `NEW.created_at := OLD.created_at`, `NEW.source_type := OLD.source_type`, dan memperbarui `NEW.updated_at := now()`.
  - **Preservasi Relasi Historis Per Kolom (`IS DISTINCT FROM` / `IS NOT DISTINCT FROM`):** Trigger memeriksa masing-masing kolom relasi secara individual:
    - Jika `NEW.account_id IS DISTINCT FROM OLD.account_id`: wajib rekening sumber baru memiliki `is_active = true`. Jika `IS NOT DISTINCT FROM`, referensi historis dipertahankan (**OD-5.1-07**).
    - Jika `NEW.destination_account_id IS DISTINCT FROM OLD.destination_account_id` (dan tidak `NULL`): wajib rekening tujuan baru memiliki `is_active = true`. Jika `IS NOT DISTINCT FROM`, referensi historis dipertahankan.
    - Jika `NEW.category_id IS DISTINCT FROM OLD.category_id` (dan tidak `NULL`): wajib kategori baru memiliki `is_active = true`. Jika `IS NOT DISTINCT FROM`, referensi historis dipertahankan.
    - Tidak diperbolehkan menukar posisi akun nonaktif secara silang (mis. memindahkan akun nonaktif dari `OLD.account_id` ke `NEW.destination_account_id`) karena kolom target mengalami `IS DISTINCT FROM`.
- **Transisi Soft-Delete (`OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL`):**
  - Memaksa `NEW.deleted_at := now()` dan `NEW.deleted_by := auth.uid()` (melempar exception jika `auth.uid() IS NULL`).
  - Menolak perubahan kolom isi transaksi (`transaction_type`, `amount`, `transaction_date`, `description`, `account_id`, `destination_account_id`, `category_id`, `payment_method`, `notes`) dalam pernyataan soft-delete agar snapshot audit tidak dimanipulasi saat penghapusan.
- **Baris Sudah Terhapus (`OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NOT NULL`):** Ditolak (`RAISE EXCEPTION`) — transaksi terhapus wajib di-restore terlebih dahulu sebelum diubah.
- **Transisi Restore (`OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL`):**
  - Otomatis membersihkan metadata penghapusan (`NEW.deleted_by := NULL`, `NEW.deletion_reason := NULL`).
  - **Wajib memvalidasi seluruh akun (`account_id`, serta `destination_account_id` bila `TRANSFER`) dan kategori (`category_id` bila `INCOME`/`EXPENSE`) berstatus aktif (`is_active = true`)** — tidak ada pengecualian preservasi saat `restore`; jika ada yang nonaktif, restore ditolak sampai entitas tersebut diaktifkan kembali.
  - Memastikan `NEW.transaction_date >= opening_balance_date` untuk setiap rekening terlibat yang memiliki `opening_balance IS NOT NULL` (melarang restore transaksi pra-baseline).

### 5.2 Inisialisasi Pertama `opening_balance` (`NULL` → Diketahui) & Penguncian Histori (Temuan 4)
- **Aturan Transisi yang Ditetapkan (`accounts BEFORE UPDATE` Trigger):**
  1. **Inisialisasi Pertama (`OLD.opening_balance IS NULL` → `NEW.opening_balance IS NOT NULL`):** **Diizinkan** mengonfigurasi saldo awal pertama kali dari `NULL` ke nilai diketahui (`>= 0`, termasuk `0`) beserta `opening_balance_date` yang wajib diisi, walaupun sudah terdapat transaksi historis pada rekening tersebut.
     - *Perlakuan Transaksi Historis:* Formula saldo (`computeAccountBalance`) **hanya menghitung transaksi dengan `transaction_date >= opening_balance_date`**. Transaksi yang lebih awal dari `opening_balance_date` **tidak** ikut dihitung sebagai mutasi setelah baseline. Saat inisialisasi ini, frontend/service wajib memeriksa transaksi sebelum `opening_balance_date` dan menampilkannya sebagai informasi/peringatan eksplisit bagi pengguna.
  2. **Penguncian Setelah Baseline Diketahui (`OLD.opening_balance IS NOT NULL`):** Apabila `OLD.opening_balance IS NOT NULL` dan terdapat **transaksi apa pun (baik aktif maupun *soft-deleted*) atau adjustment** pada rekening tersebut, maka perubahan lanjutan atas `opening_balance` maupun `opening_balance_date` **dikunci dan ditolak** (`RAISE EXCEPTION`). Perbaikan saldo selanjutnya dilakukan melalui `CORRECTION` adjustment, bukan menulis ulang saldo awal. *(Jika akun belum pernah memiliki transaksi maupun adjustment apa pun, perubahan atau pengembalian ke `NULL` tetap boleh dilakukan).*
  3. **Proteksi Restore Transaksi *Soft-Deleted*:** Trigger `BEFORE UPDATE` pada `transactions` saat restore menolak pemulihan transaksi jika `transaction_date < account.opening_balance_date` pada rekening mana pun yang terlibat dan telah memiliki baseline diketahui.
  4. **Ketergantungan Adjustment:** Baik `VALUATION` maupun `CORRECTION` tetap mewajibkan `opening_balance IS NOT NULL` dan `effective_date >= opening_balance_date`.
  5. **Penyelarasan Kode Frontend:** Penyelarasan `accountService.ts` dan `AccountDialog.tsx` agar membolehkan inisialisasi pertama `NULL -> diketahui` sekaligus mengunci perubahan sesudah diketahui bila ada histori aktif maupun *soft-deleted* dijadwalkan pada **Step 5.2 (Tahap 8)**.

### 5.3 Privileges Column-Level (`INSERT` & `UPDATE`) & Anti-Bypass RPC `SECURITY INVOKER` (Temuan 6)
- RPC `public.record_investment_valuation(p_account_id uuid, p_new_value numeric, p_effective_date date, p_note text)` berjalan sebagai **`SECURITY INVOKER`** dengan **`RETURNS public.account_adjustments`** agar tunduk penuh pada `auth.uid()` dan RLS.
- **Aturan Kolom `updated_at`:** Trigger server penetapan `updated_at := now()` (`BEFORE UPDATE`) **hanya berlaku pada empat tabel yang memiliki kolom `updated_at` (`profiles`, `accounts`, `categories`, `transactions`)**. Tabel `account_adjustments` bersifat *append-only* dan **tidak memiliki kolom `updated_at`** maupun hak `UPDATE`.
- **Privilege Minimal Eksplisit (`authenticated` — Column-Level `INSERT` & Column-Level `UPDATE`):**
  - `REVOKE ALL ON FUNCTION public.record_investment_valuation(uuid, numeric, date, text) FROM PUBLIC, anon;`
  - `GRANT EXECUTE ON FUNCTION public.record_investment_valuation(uuid, numeric, date, text) TO authenticated;`
  - `GRANT SELECT, UPDATE (full_name) ON public.profiles TO authenticated;` *(tanpa `INSERT` & tanpa `DELETE`; kolom `id`, `base_currency`, `created_at`, `updated_at` terlindungi)*
  - `GRANT SELECT, INSERT (name, account_type, institution_name, opening_balance, opening_balance_date, notes), UPDATE (name, account_type, institution_name, opening_balance, opening_balance_date, is_active, notes) ON public.accounts TO authenticated;` *(kolom `id`, `user_id`, `currency`, `is_active` saat insert, `created_at`, `updated_at` menggunakan default/trigger server; memegang column-level `UPDATE` + `SELECT` memenuhi syarat PostgreSQL untuk `SELECT ... FOR UPDATE` pada `accounts`; `SupabaseAccountService.create()` hanya mengirim 6 kolom input tersebut tanpa field sistem)*
  - `GRANT SELECT, INSERT (name, category_type), UPDATE (name, is_active) ON public.categories TO authenticated;` *(kolom `id`, `user_id`, `is_default`, `is_active` saat insert, `created_at`, `updated_at` menggunakan default/trigger server; `SupabaseCategoryService.create()` hanya mengirim `name` dan `category_type`)*
  - `GRANT SELECT, INSERT (transaction_type, amount, transaction_date, description, account_id, destination_account_id, category_id, payment_method, notes, source_type), UPDATE (transaction_type, amount, transaction_date, description, account_id, destination_account_id, category_id, payment_method, notes, deleted_at, deletion_reason) ON public.transactions TO authenticated;` *(kolom `id`, `user_id`, `created_at`, `updated_at`, `deleted_at` saat insert, `deleted_by`, `deletion_reason` saat insert ditetapkan via default/trigger; `SupabaseTransactionService.create()` tidak mengirim field sistem)*
  - `GRANT SELECT, INSERT (account_id, adjustment_type, amount_delta, effective_date, previous_value, new_value, note) ON public.account_adjustments TO authenticated;` *(kolom `id`, `user_id`, `created_at`, `created_by` ditetapkan default/trigger; tanpa `UPDATE`, tanpa `DELETE`, dan tanpa `updated_at`; dipakai oleh RPC `record_investment_valuation` dan direct `INSERT` untuk `CORRECTION`)*
- **Penutupan Celah Direct PostgREST `INSERT` (`VALUATION` & `CORRECTION`):** Karena `authenticated` memegang column-level `GRANT INSERT` pada `account_adjustments` (digunakan langsung oleh `CORRECTION` dan secara invoker oleh `record_investment_valuation`), panggilan `POST /rest/v1/account_adjustments` langsung akan **ditolak oleh privilege** jika mencoba memalsukan kolom sistem (`id`, `user_id`, `created_at`, `created_by`), dan tetap melewati `BEFORE INSERT` trigger pada `account_adjustments` yang:
  1. Mengunci akun `FOR UPDATE`, memaksa `NEW.user_id := auth.uid()`, `NEW.created_by := auth.uid()`, `NEW.created_at := now()`, serta memvalidasi `NEW.amount_delta <> 0`.
  2. Memastikan `accounts.is_active = true`, `opening_balance IS NOT NULL`, dan `NEW.effective_date >= opening_balance_date` (baik untuk `VALUATION` maupun `CORRECTION`).
  3. Khusus `VALUATION`: memvalidasi `account_type = 'INVESTMENT'`, menolak apabila `hasSubsequentEntries = true` (`transaction_date > effective_date` atau `adj.effective_date > effective_date`), menghitung `v_prev` server-side as-of `effective_date` (`opening_balance_date <= date <= effective_date`, konsisten dengan `calculations.ts`), dan mewajibkan `NEW.previous_value = v_prev` serta `NEW.amount_delta = NEW.new_value - v_prev` (menolak angka palsu dari klien).

### 5.4 Provisioning Default Pengguna Baru (`OD-5.1-08`)
- Trigger `AFTER INSERT ON auth.users` memanggil `public.handle_new_user()` (`SECURITY DEFINER`, `SET search_path = ''`, seluruh referensi tabel/fungsi *schema-qualified* seperti `public.profiles`, `public.categories`, `pg_catalog.*`).
- Hak `EXECUTE` dicabut dari `PUBLIC`, `anon`, dan `authenticated`; fungsi dimiliki oleh owner skema (`postgres` / `supabase_admin`).
- Dalam satu transaksi signup atomik, trigger membuat 1 baris `public.profiles` dan 6 kategori bawaan (`is_default = true`, `is_active = true`) sesuai definisi kanonik `INITIAL_MOCK_CATEGORIES` pada `src/data/mockData.ts` (`INCOME`: `Gaji`, `Pendapatan Lepas`; `EXPENSE`: `Makanan & Minuman`, `Transportasi`, `Belanja`, `Tagihan`). Kegagalan provisioning otomatis menggagalkan signup, dan trigger tidak berjalan ulang saat login berikutnya (**OD-5.1-06**).

---

## 6. Ringkasan Keputusan Final (`OD-5.1-01` s.d. `OD-5.1-08`) & Keputusan Teknis Tambahan

| ID | Topik | Status | Keputusan Terfinalisasi |
| :-: | :--- | :--- | :--- |
| **OD-5.1-01** | Email & Profile | **FINAL** | `profiles` menyimpan `id`, `full_name`, `base_currency`, timestamps; email dikelola `auth.users.email` dan diubah via `supabase.auth.updateUser()`. |
| **OD-5.1-02** | Account Archive | **FINAL** | Satu lifecycle tunggal via `is_active` pada `accounts`; tanpa `deleted_at`/`deleted_by`; pensiunkan `archive()` di Step 5.2. |
| **OD-5.1-03** | `CORRECTION` | **FINAL** | Berlaku untuk semua tipe aset V1 (`opening_balance` diketahui), `note` wajib, mengubah saldo & total aset, tidak masuk income/expense. |
| **OD-5.1-04** | Adjustment History | **FINAL** | Append-only/immutable (`deleted_at` dihapus dari `account_adjustments` V1); koreksi via adjustment baru; batasi `softDelete()` di Step 5.2. |
| **OD-5.1-05** | Backdated Valuation | **FINAL** | `hasSubsequentEntries = true` ditolak via locking bersama + RPC; tanpa silent recalculation. |
| **OD-5.1-06** | Default Categories | **FINAL** | 6 kategori default (`is_default = true`) boleh di-rename & di-deactivate, dilarang hard-delete, tidak dibuat ulang saat login berikutnya; unique index mencakup kategori nonaktif. |
| **OD-5.1-07** | Transaksi Historis di Rekening Nonaktif | **FINAL** | Edit metadata tetap boleh mempertahankan `account_id`/`destination_account_id` historis; akun nonaktif ditolak untuk transaksi baru dan sebagai pengganti (`preservedAccountId` diselaraskan di Step 5.2). |
| **OD-5.1-08** | Default Provisioning | **FINAL** | Trigger `AFTER INSERT ON auth.users` (`SECURITY DEFINER`, `SET search_path = ''`, schema-qualified names, `REVOKE EXECUTE` dari `PUBLIC/anon/authenticated`); gagal provisioning = signup rollback. |
| **TR-5.1-01** | User Deletion & FK | **FINAL (Disetujui V1)** | `profiles.id -> auth.users(id)` memakai `ON DELETE CASCADE`; seluruh FK domain anak & relasi keuangan/audit memakai `ON DELETE RESTRICT`; *Restricted User Deletion* disetujui untuk V1 (penghapusan user berdata memakai prosedur terurut admin; self-service deletion dijadwalkan pasca-V1 pada `OD-5.1-09`). |
| **TR-5.1-02** | Concurrency & Locking | **FINAL** | Seluruh mutasi ledger (`transactions` dengan branching `TG_OP`, `account_adjustments`, `VALUATION` RPC) mengunci baris `accounts` `FOR UPDATE` berurutan `ORDER BY id ASC`. |
| **TR-5.1-03** | Opening Balance (`NULL` → Diketahui & Penguncian) | **FINAL** | Inisialisasi pertama `NULL` → diketahui (termasuk `0`) diizinkan meski sudah ada transaksi (transaksi `< opening_balance_date` dikecualikan dari saldo baseline & restore pra-baseline ditolak); setelah diketahui, perubahan dikunci bila ada histori aktif maupun soft-deleted. |
| **TR-5.2-01** | Keputusan Final Step 5.2.2 | **FINAL** | `record_investment_valuation` memakai `RETURNS public.account_adjustments`; `amount_delta <> 0`; `CORRECTION` via direct `INSERT` + trigger/RLS tanpa RPC khusus V1; `restore` wajib akun/kategori `is_active = true`; preservasi edit historis per kolom via `IS DISTINCT FROM` / `IS NOT DISTINCT FROM`; batas tanggal `>` dan `<=` identik dengan `calculations.ts`. |

---

## 7. Kebutuhan Pasca-V1

- **OD-5.1-09 (Self-Service Account Deletion — Kebutuhan Pasca-V1):** Kebijakan *Restricted User Deletion* telah **FINAL dan disetujui untuk V1**. Fitur *Delete My Account* mandiri tetap dicatat sebagai kebutuhan pasca-V1 dan kelak diimplementasikan via Edge Function / RPC penghapusan terurut sebelum menghapus akun pada `auth.users`.
