import type { ProcessingClassification, QuarantineReasonCode, RawEmailMessage } from "../../types";

export interface GroundTruthFields {
  amount: number | null;
  transactionDate: string | null;
  transactionType: "INCOME" | "EXPENSE" | null;
  counterparty: string | null;
  referenceId: string | null;
}

export interface LabeledCorpusEntry {
  message: RawEmailMessage;
  expectedClassification: ProcessingClassification;
  expectedQuarantineReason?: QuarantineReasonCode;
  expectedDuplicateReason?: "PROVIDER_MESSAGE_ID" | "REFERENCE_COMPOSITE_KEY";
  groundTruth: GroundTruthFields;
  /** Optional tag documenting realistic hard/boundary cases for error taxonomy. */
  note?: string;
}

const JAGO_SENDER = "Bank Jago <no-reply@jago.com>";

function makeJagoInflowEmail(params: {
  id: string;
  subject: string;
  receivedAt: string;
  fromName: string;
  fromDetail?: string;
  toPocket?: string;
  amountText: string;
  dateText: string;
  referenceId?: string;
}): RawEmailMessage {
  const lines = [
    "Hai Nasabah Jago,",
    "",
    "Kantong Jago-mu telah menerima sejumlah uang dan berikut rinciannya:",
    "",
    "Ringkasan transaksi",
    "",
    "Dari:",
    params.fromName,
    ...(params.fromDetail ? [params.fromDetail] : []),
    "",
    "Ke:",
    params.toPocket ?? "MA • #####",
    "",
    "Jumlah:",
    params.amountText,
    "",
    "Tanggal transaksi:",
    params.dateText,
    ...(params.referenceId ? ["", "ID Transaksi:", params.referenceId] : []),
    "",
    "Ada pertanyaan? Hubungi Tanya Jago.",
    "PT Bank Jago Tbk",
  ];

  return {
    providerMessageId: params.id,
    sender: JAGO_SENDER,
    subject: params.subject,
    receivedAt: params.receivedAt,
    bodyText: lines.join("\n"),
  };
}

function makeJagoOutflowEmail(params: {
  id: string;
  subject: string;
  receivedAt: string;
  fromPocket?: string;
  toMerchant: string;
  merchantDetail?: string;
  amountText: string;
  dateText: string;
  statusText?: string;
  referenceId?: string;
  qris?: {
    acquirer?: string;
    location?: string;
    terminalId?: string;
    pan?: string;
    tip?: string;
  };
}): RawEmailMessage {
  const lines = [
    "Hai Nasabah Jago,",
    "",
    "Terima kasih sudah bertransaksi dengan Jago! Kamu baru saja mengirimkan uang, berikut rinciannya:",
    "",
    "Ringkasan transaksi",
    "",
    "Dari:",
    params.fromPocket ?? "1111111",
    "",
    "Ke:",
    params.toMerchant,
    ...(params.merchantDetail ? [params.merchantDetail] : []),
    "",
    "Jumlah:",
    params.amountText,
    "",
    "Tanggal Transaksi:",
    params.dateText,
    "",
    "Status Transaksi:",
    params.statusText ?? "Berhasil",
    ...(params.referenceId ? ["", "ID Transaksi:", params.referenceId] : []),
    ...(params.qris?.acquirer ? ["", "Nama Acquirer:", params.qris.acquirer] : []),
    ...(params.qris?.location ? ["", "Lokasi Merchant:", params.qris.location] : []),
    ...(params.qris?.terminalId ? ["", "ID Terminal:", params.qris.terminalId] : []),
    ...(params.qris?.pan ? ["", "PAN Nasabah:", params.qris.pan] : []),
    ...(params.qris?.tip ? ["", "Jumlah Tip:", params.qris.tip] : []),
    "",
    "Jika kamu tidak merasa melakukan transaksi ini, segera hubungi Tanya Jago.",
    "PT Bank Jago Tbk",
  ];

  return {
    providerMessageId: params.id,
    sender: JAGO_SENDER,
    subject: params.subject,
    receivedAt: params.receivedAt,
    bodyText: lines.join("\n"),
  };
}

/**
 * 42-email labeled Bank Jago evaluation corpus covering:
 * - 12 INFLOW notifications (including exact template & HTML-only email)
 * - 12 OUTFLOW notifications (QRIS, tip > 0, transfers, 2 realistic hard edge cases)
 * - 6 NON_TRANSACTION emails (promo, OTP, login, password, maintenance, e-statement)
 * - 7 NEEDS_REVIEW emails (Gagal, Pending, missing amount, invalid date, unknown template, zero amount, ambiguous layout)
 * - 5 DUPLICATE emails (3 providerMessageId retries + 2 cross-message reference collisions)
 */
export const BANK_JAGO_CORPUS: readonly LabeledCorpusEntry[] = [
  // ===========================================================================
  // A. INFLOW (12 emails)
  // ===========================================================================
  {
    message: makeJagoInflowEmail({
      id: "jago-in-01",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-17T00:41:00Z",
      fromName: "PT NUSANTARA DIGITAL",
      fromDetail: "Citibank • ######",
      toPocket: "MA • #####",
      amountText: "Rp105.359",
      dateText: "17 December 2026 07:41 WIB",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 105359,
      transactionDate: "2026-12-17",
      transactionType: "INCOME",
      counterparty: "PT NUSANTARA DIGITAL",
      referenceId: null,
    },
    note: "Exact real Bank Jago INFLOW template (masked bank detail ignored as reference).",
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-in-02",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-01T02:10:00Z",
      fromName: "PT KARYA MANDIRI TEKNOLOGI",
      fromDetail: "BCA • ######",
      toPocket: "MA • #####",
      amountText: "Rp6.500.000",
      dateText: "01 December 2026 09:10 WIB",
      referenceId: "JGO-IN-20261201-001",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 6500000,
      transactionDate: "2026-12-01",
      transactionType: "INCOME",
      counterparty: "PT KARYA MANDIRI TEKNOLOGI",
      referenceId: "JGO-IN-20261201-001",
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-in-03",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-03T04:05:00Z",
      fromName: "BIBIT TUMBUH BERSAMA",
      fromDetail: "2026120399887766",
      toPocket: "MA • #####",
      amountText: "Rp250.000",
      dateText: "03 December 2026 11:05 WIB",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 250000,
      transactionDate: "2026-12-03",
      transactionType: "INCOME",
      counterparty: "BIBIT TUMBUH BERSAMA",
      referenceId: "2026120399887766",
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-in-04",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-04T06:22:00Z",
      fromName: "BUDI SANTOSO",
      fromDetail: "Mandiri • ######",
      toPocket: "MA • #####",
      amountText: "Rp 325.000",
      dateText: "04 Desember 2026, 13:22 WIB",
      referenceId: "TRF-20261204-8821",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 325000,
      transactionDate: "2026-12-04",
      transactionType: "INCOME",
      counterparty: "BUDI SANTOSO",
      referenceId: "TRF-20261204-8821",
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-in-05",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-05T08:00:00Z",
      fromName: "SITI RAHMA",
      fromDetail: "BNI • ######",
      toPocket: "MA • #####",
      amountText: "Rp175.000",
      dateText: "05 December 2026 15:00 WIB",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 175000,
      transactionDate: "2026-12-05",
      transactionType: "INCOME",
      counterparty: "SITI RAHMA",
      referenceId: null,
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-in-06",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-06T09:15:00Z",
      fromName: "KREATIF STUDIO BANDUNG",
      fromDetail: "BRI • ######",
      toPocket: "MA • #####",
      amountText: "Rp1.450.000,50",
      dateText: "06 Desember 2026 16:15 WIB",
      referenceId: "INV-2026-0915",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 1450000.5,
      transactionDate: "2026-12-06",
      transactionType: "INCOME",
      counterparty: "KREATIF STUDIO BANDUNG",
      referenceId: "INV-2026-0915",
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-in-07",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-07T10:30:00Z",
      fromName: "TOKOPEDIA REFUND",
      fromDetail: "Permata • ######",
      toPocket: "MA • #####",
      amountText: "Rp89.900",
      dateText: "07 December 2026 17:30 WIB",
      referenceId: "RFD-77112233",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 89900,
      transactionDate: "2026-12-07",
      transactionType: "INCOME",
      counterparty: "TOKOPEDIA REFUND",
      referenceId: "RFD-77112233",
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-in-08",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-08T01:45:00Z",
      fromName: "DIVIDEN RDPU JAGO",
      toPocket: "MA • #####",
      amountText: "Rp42.500",
      dateText: "08 December 2026 08:45 WIB",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 42500,
      transactionDate: "2026-12-08",
      transactionType: "INCOME",
      counterparty: "DIVIDEN RDPU JAGO",
      referenceId: null,
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-in-09",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-09T03:00:00Z",
      fromName: "ANDI PRATAMA",
      fromDetail: "BSI • ######",
      toPocket: "MA • #####",
      amountText: "Rp500.000",
      dateText: "09 Desember 2026 10:00 WIB",
      referenceId: "TRF202612090101",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 500000,
      transactionDate: "2026-12-09",
      transactionType: "INCOME",
      counterparty: "ANDI PRATAMA",
      referenceId: "TRF202612090101",
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-in-10",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-10T05:12:00Z",
      fromName: "PT INDO DATA SOLUSI",
      fromDetail: "CIMB • ######",
      toPocket: "MA • #####",
      amountText: "Rp900.000",
      dateText: "10 December 2026 12:12 WIB",
      referenceId: "PAY-20261210-12",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 900000,
      transactionDate: "2026-12-10",
      transactionType: "INCOME",
      counterparty: "PT INDO DATA SOLUSI",
      referenceId: "PAY-20261210-12",
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-in-11",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-11T07:50:00Z",
      fromName: "HENDRA WIJAYA",
      fromDetail: "Danamon • ######",
      toPocket: "MA • #####",
      amountText: "Rp120.000",
      dateText: "11 December 2026 14:50 WIB",
    }),
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 120000,
      transactionDate: "2026-12-11",
      transactionType: "INCOME",
      counterparty: "HENDRA WIJAYA",
      referenceId: null,
    },
  },
  {
    message: {
      providerMessageId: "jago-in-12-html",
      sender: JAGO_SENDER,
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-12T02:30:00Z",
      bodyText: "",
      bodyHtml:
        "<div><p>Kantong Jago-mu telah menerima sejumlah uang dan berikut rinciannya:</p><p><strong>Ringkasan transaksi</strong></p><table><tr><td>Dari:</td><td>CV MITRA ABADI<br/>BCA &bull; ######</td></tr><tr><td>Ke:</td><td>MA &bull; #####</td></tr><tr><td>Jumlah:</td><td>Rp410.000</td></tr><tr><td>Tanggal transaksi:</td><td>12 December 2026 09:30 WIB</td></tr></table></div>",
    },
    expectedClassification: "INFLOW",
    groundTruth: {
      amount: 410000,
      transactionDate: "2026-12-12",
      transactionType: "INCOME",
      counterparty: "CV MITRA ABADI",
      referenceId: null,
    },
    note: "HTML-only email body verifying stripHtmlToText fallback.",
  },

  // ===========================================================================
  // B. OUTFLOW (12 emails)
  // ===========================================================================
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-01",
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-17T05:19:00Z",
      fromPocket: "1111111",
      toMerchant: "GEGERKALONG AYAM D OKEH",
      merchantDetail: "9360000200430291026",
      amountText: "Rp 12.500",
      dateText: "17 December 2026, 12:19 WIB",
      statusText: "Berhasil",
      qris: {
        acquirer: "PT Bank Mandiri (Persero) Tbk",
        location: "Bandung",
        terminalId: "A01",
        pan: "936005421234567890",
        tip: "Rp 0",
      },
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 12500,
      transactionDate: "2026-12-17",
      transactionType: "EXPENSE",
      counterparty: "GEGERKALONG AYAM D OKEH (Bandung)",
      referenceId: "9360000200430291026",
    },
    note: "Exact real Bank Jago QRIS OUTFLOW template.",
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-02",
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-02T01:20:00Z",
      fromPocket: "1111111",
      toMerchant: "KOPI TUKU SETIABUDI",
      merchantDetail: "9360000200430292001",
      amountText: "Rp 28.000",
      dateText: "02 December 2026, 08:20 WIB",
      statusText: "Berhasil",
      qris: {
        acquirer: "PT Bank Central Asia Tbk",
        location: "Jakarta",
        terminalId: "T02",
        tip: "Rp 2.000",
      },
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 30000,
      transactionDate: "2026-12-02",
      transactionType: "EXPENSE",
      counterparty: "KOPI TUKU SETIABUDI (Jakarta)",
      referenceId: "9360000200430292001",
    },
    note: "QRIS outflow with positive tip (Rp 28.000 + Rp 2.000 = Rp 30.000).",
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-03",
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-03T11:45:00Z",
      fromPocket: "1111111",
      toMerchant: "INDOMARET GEGERKALONG HILIR",
      merchantDetail: "9360000200430293005",
      amountText: "Rp 64.700",
      dateText: "03 Desember 2026, 18:45 WIB",
      statusText: "Berhasil",
      qris: {
        acquirer: "PT Bank Mandiri (Persero) Tbk",
        location: "Bandung",
        tip: "Rp 0",
      },
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 64700,
      transactionDate: "2026-12-03",
      transactionType: "EXPENSE",
      counterparty: "INDOMARET GEGERKALONG HILIR (Bandung)",
      referenceId: "9360000200430293005",
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-04",
      subject: "Transfer keluar berhasil",
      receivedAt: "2026-12-04T03:00:00Z",
      fromPocket: "1111111",
      toMerchant: "PLN PRABAYAR PASCABAYAR",
      amountText: "Rp 202.500",
      dateText: "04 December 2026, 10:00 WIB",
      statusText: "Berhasil",
      referenceId: "PLN-20261204-5521",
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 202500,
      transactionDate: "2026-12-04",
      transactionType: "EXPENSE",
      counterparty: "PLN PRABAYAR PASCABAYAR",
      referenceId: "PLN-20261204-5521",
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-05",
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-05T05:30:00Z",
      fromPocket: "1111111",
      toMerchant: "WARUNG NASI & SOTO PAK HADI",
      merchantDetail: "9360000200430295100",
      amountText: "Rp 35.000",
      dateText: "05 December 2026, 12:30 WIB",
      statusText: "Berhasil",
      qris: {
        acquirer: "BRI",
        location: "Bandung",
        tip: "Rp 0",
      },
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 35000,
      transactionDate: "2026-12-05",
      transactionType: "EXPENSE",
      counterparty: "WARUNG NASI & SOTO PAK HADI (Bandung)",
      referenceId: "9360000200430295100",
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-06",
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-06T07:10:00Z",
      fromPocket: "1111111",
      toMerchant: "APOTEK KIMIA FARMA DAGO",
      merchantDetail: "9360000200430296012",
      amountText: "Rp 78.500",
      dateText: "06 December 2026, 14:10 WIB",
      statusText: "Berhasil",
      qris: {
        acquirer: "PT Bank Negara Indonesia (Persero) Tbk",
        location: "Bandung",
        terminalId: "KF09",
        tip: "Rp 0",
      },
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 78500,
      transactionDate: "2026-12-06",
      transactionType: "EXPENSE",
      counterparty: "APOTEK KIMIA FARMA DAGO (Bandung)",
      referenceId: "9360000200430296012",
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-07",
      subject: "Transfer keluar berhasil",
      receivedAt: "2026-12-07T08:40:00Z",
      fromPocket: "1111111",
      toMerchant: "BIZNET NETWORKS HOME",
      amountText: "Rp 375.000",
      dateText: "07 December 2026, 15:40 WIB",
      statusText: "Berhasil",
      referenceId: "BIZ-20261207-3310",
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 375000,
      transactionDate: "2026-12-07",
      transactionType: "EXPENSE",
      counterparty: "BIZNET NETWORKS HOME",
      referenceId: "BIZ-20261207-3310",
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-08",
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-08T10:15:00Z",
      fromPocket: "1111111",
      toMerchant: "GRAMEDIA MERDEKA / BUKU",
      merchantDetail: "9360000200430298800",
      amountText: "Rp 145.000",
      dateText: "08 Desember 2026, 17:15 WIB",
      statusText: "Berhasil",
      qris: {
        acquirer: "BCA",
        location: "Bandung",
        tip: "Rp 0",
      },
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 145000,
      transactionDate: "2026-12-08",
      transactionType: "EXPENSE",
      counterparty: "GRAMEDIA MERDEKA / BUKU (Bandung)",
      referenceId: "9360000200430298800",
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-09",
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-09T04:20:00Z",
      fromPocket: "1111111",
      toMerchant: "PARKIR STASIUN BANDUNG",
      merchantDetail: "9360000200430299111",
      amountText: "Rp 10.000",
      dateText: "09 December 2026, 11:20 WIB",
      statusText: "Berhasil",
      qris: {
        acquirer: "GoPay",
        location: "Bandung",
        tip: "Rp 5.000",
      },
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 15000,
      transactionDate: "2026-12-09",
      transactionType: "EXPENSE",
      counterparty: "PARKIR STASIUN BANDUNG (Bandung)",
      referenceId: "9360000200430299111",
    },
    note: "QRIS outflow with positive tip (Rp 10.000 + Rp 5.000 = Rp 15.000).",
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-10",
      subject: "Transfer keluar berhasil",
      receivedAt: "2026-12-10T06:00:00Z",
      fromPocket: "1111111",
      toMerchant: "RINA KOS SUKASARI",
      amountText: "Rp 1.250.000,50",
      dateText: "10 December 2026, 13:00 WIB",
      statusText: "Berhasil",
      referenceId: "KOS-20261210-9901",
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 1250000.5,
      transactionDate: "2026-12-10",
      transactionType: "EXPENSE",
      counterparty: "RINA KOS SUKASARI",
      referenceId: "KOS-20261210-9901",
    },
  },
  {
    // Honest hard case #1: QRIS merchant ID embedded inline with merchant name after dash.
    // Rule-based parser keeps the combined string in `description` and misses `referenceId`.
    message: makeJagoOutflowEmail({
      id: "jago-out-11-inline-ref",
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-11T09:05:00Z",
      fromPocket: "1111111",
      toMerchant: "KOPI KENANGAN - 9360000200439988776",
      amountText: "Rp 24.000",
      dateText: "11 December 2026, 16:05 WIB",
      statusText: "Berhasil",
      qris: {
        acquirer: "ShopeePay",
        location: "Bandung",
        tip: "Rp 0",
      },
    }),
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 24000,
      transactionDate: "2026-12-11",
      transactionType: "EXPENSE",
      counterparty: "KOPI KENANGAN (Bandung)",
      referenceId: "9360000200439988776",
    },
    note: "Realistic hard case: inline merchant ID not separated into dedicated line.",
  },
  {
    // Honest hard case #2: Drifted narrative outflow format without key-value Ringkasan transaksi block.
    message: {
      providerMessageId: "jago-out-12-drifted-layout",
      sender: JAGO_SENDER,
      subject: "Pembayaran otomatis berhasil",
      receivedAt: "2026-12-12T11:00:00Z",
      bodyText:
        "Hai Nasabah Jago,\n\nTerima kasih sudah bertransaksi dengan Jago! Kamu baru saja mengirimkan uang sebesar Rp 54.000 ke SPOTIFY INDONESIA pada 12 December 2026, 18:00 WIB dari Kantong 1111111 dengan status Berhasil.",
    },
    expectedClassification: "OUTFLOW",
    groundTruth: {
      amount: 54000,
      transactionDate: "2026-12-12",
      transactionType: "EXPENSE",
      counterparty: "SPOTIFY INDONESIA",
      referenceId: null,
    },
    note: "Realistic hard case: narrative single-sentence layout outside standard Ringkasan transaksi block.",
  },

  // ===========================================================================
  // C. NON_TRANSACTION (6 emails)
  // ===========================================================================
  {
    message: {
      providerMessageId: "jago-non-01",
      sender: JAGO_SENDER,
      subject: "Promo Cashback 50% pakai QRIS Jago!",
      receivedAt: "2026-12-01T09:00:00Z",
      bodyText: "Nikmati promo cashback spesial akhir tahun di merchant pilihan Anda.",
    },
    expectedClassification: "NON_TRANSACTION",
    groundTruth: {
      amount: null,
      transactionDate: null,
      transactionType: null,
      counterparty: null,
      referenceId: null,
    },
  },
  {
    message: {
      providerMessageId: "jago-non-02",
      sender: JAGO_SENDER,
      subject: "Kode OTP Verifikasi Login Jago",
      receivedAt: "2026-12-02T10:00:00Z",
      bodyText: "Jangan bagikan kode OTP 882194 kepada siapa pun. Berlaku 3 menit.",
    },
    expectedClassification: "NON_TRANSACTION",
    groundTruth: {
      amount: null,
      transactionDate: null,
      transactionType: null,
      counterparty: null,
      referenceId: null,
    },
  },
  {
    message: {
      providerMessageId: "jago-non-03",
      sender: JAGO_SENDER,
      subject: "Aktivitas login baru terdeteksi",
      receivedAt: "2026-12-03T11:00:00Z",
      bodyText: "Akun Jago kamu baru saja berhasil masuk dari perangkat baru Android.",
    },
    expectedClassification: "NON_TRANSACTION",
    groundTruth: {
      amount: null,
      transactionDate: null,
      transactionType: null,
      counterparty: null,
      referenceId: null,
    },
  },
  {
    message: {
      providerMessageId: "jago-non-04",
      sender: JAGO_SENDER,
      subject: "Perubahan kata sandi akun Jago",
      receivedAt: "2026-12-04T12:00:00Z",
      bodyText: "Pemberitahuan keamanan: perubahan kata sandi akun Jago telah berhasil diproses.",
    },
    expectedClassification: "NON_TRANSACTION",
    groundTruth: {
      amount: null,
      transactionDate: null,
      transactionType: null,
      counterparty: null,
      referenceId: null,
    },
  },
  {
    message: {
      providerMessageId: "jago-non-05",
      sender: JAGO_SENDER,
      subject: "Informasi pemeliharaan sistem terjadwal",
      receivedAt: "2026-12-05T13:00:00Z",
      bodyText: "Kami akan melakukan pemeliharaan sistem pada Minggu pukul 01:00 - 03:00 WIB.",
    },
    expectedClassification: "NON_TRANSACTION",
    groundTruth: {
      amount: null,
      transactionDate: null,
      transactionType: null,
      counterparty: null,
      referenceId: null,
    },
  },
  {
    message: {
      providerMessageId: "jago-non-06",
      sender: JAGO_SENDER,
      subject: "E-Statement Kantong Jago November 2026",
      receivedAt: "2026-12-06T00:00:00Z",
      bodyText: "Ringkasan bulanan dan e-statement rekening kamu untuk periode November 2026 sudah tersedia di aplikasi.",
    },
    expectedClassification: "NON_TRANSACTION",
    groundTruth: {
      amount: null,
      transactionDate: null,
      transactionType: null,
      counterparty: null,
      referenceId: null,
    },
  },

  // ===========================================================================
  // D. NEEDS_REVIEW / QUARANTINE (7 emails)
  // ===========================================================================
  {
    message: makeJagoOutflowEmail({
      id: "jago-q-01-failed",
      subject: "Transaksi QRIS Gagal",
      receivedAt: "2026-12-13T03:00:00Z",
      fromPocket: "1111111",
      toMerchant: "RESTORAN SEDERHANA",
      merchantDetail: "9360000200430990001",
      amountText: "Rp 85.000",
      dateText: "13 December 2026, 10:00 WIB",
      statusText: "Gagal",
    }),
    expectedClassification: "NEEDS_REVIEW",
    expectedQuarantineReason: "NON_SUCCESS_STATUS",
    groundTruth: {
      amount: 85000,
      transactionDate: "2026-12-13",
      transactionType: "EXPENSE",
      counterparty: "RESTORAN SEDERHANA",
      referenceId: "9360000200430990001",
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-q-02-pending",
      subject: "Transfer sedang diproses",
      receivedAt: "2026-12-13T04:00:00Z",
      fromPocket: "1111111",
      toMerchant: "TOKO BANGUNAN JAYA",
      amountText: "Rp 450.000",
      dateText: "13 December 2026, 11:00 WIB",
      statusText: "Pending",
      referenceId: "PND-20261213-002",
    }),
    expectedClassification: "NEEDS_REVIEW",
    expectedQuarantineReason: "NON_SUCCESS_STATUS",
    groundTruth: {
      amount: 450000,
      transactionDate: "2026-12-13",
      transactionType: "EXPENSE",
      counterparty: "TOKO BANGUNAN JAYA",
      referenceId: "PND-20261213-002",
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-q-03-missing-amt",
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-14T02:00:00Z",
      fromName: "PENGIRIM TANPA NOMINAL",
      toPocket: "MA • #####",
      amountText: "",
      dateText: "14 December 2026 09:00 WIB",
    }),
    expectedClassification: "NEEDS_REVIEW",
    expectedQuarantineReason: "MISSING_AMOUNT",
    groundTruth: {
      amount: null,
      transactionDate: "2026-12-14",
      transactionType: "INCOME",
      counterparty: "PENGIRIM TANPA NOMINAL",
      referenceId: null,
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-q-04-invalid-date",
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-14T05:00:00Z",
      fromPocket: "1111111",
      toMerchant: "WARUNG KOPI MALAM",
      amountText: "Rp 18.000",
      dateText: "31 Februari 2026, 12:00 WIB",
      statusText: "Berhasil",
    }),
    expectedClassification: "NEEDS_REVIEW",
    expectedQuarantineReason: "INVALID_DATE",
    groundTruth: {
      amount: 18000,
      transactionDate: null,
      transactionType: "EXPENSE",
      counterparty: "WARUNG KOPI MALAM",
      referenceId: null,
    },
  },
  {
    message: {
      providerMessageId: "other-q-05-unknown-bank",
      sender: "BCA <notifikasi@klikbca.com>",
      subject: "Internet Banking BCA - Info Transaksi",
      receivedAt: "2026-12-15T01:00:00Z",
      bodyText: "Anda telah melakukan transfer sebesar Rp 500.000 ke rekening 1234567890 pada 15/12/2026.",
    },
    expectedClassification: "NEEDS_REVIEW",
    expectedQuarantineReason: "UNKNOWN_TEMPLATE",
    groundTruth: {
      amount: null,
      transactionDate: null,
      transactionType: null,
      counterparty: null,
      referenceId: null,
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-q-06-zero-amt",
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-15T04:00:00Z",
      fromPocket: "1111111",
      toMerchant: "VERIFIKASI KARTU",
      amountText: "Rp 0",
      dateText: "15 December 2026, 11:00 WIB",
      statusText: "Berhasil",
    }),
    expectedClassification: "NEEDS_REVIEW",
    expectedQuarantineReason: "INVALID_AMOUNT",
    groundTruth: {
      amount: null,
      transactionDate: "2026-12-15",
      transactionType: "EXPENSE",
      counterparty: "VERIFIKASI KARTU",
      referenceId: null,
    },
  },
  {
    message: {
      providerMessageId: "jago-q-07-ambiguous",
      sender: JAGO_SENDER,
      subject: "Informasi transaksi Kantong Jago",
      receivedAt: "2026-12-15T06:00:00Z",
      bodyText:
        "Ringkasan transaksi\nDari:\nMA • #####\nKe:\nREKENING X\nJumlah:\nRp 75.000\nTanggal transaksi:\n15 December 2026 13:00 WIB",
    },
    expectedClassification: "NEEDS_REVIEW",
    expectedQuarantineReason: "AMBIGUOUS_LAYOUT",
    groundTruth: {
      amount: 75000,
      transactionDate: "2026-12-15",
      transactionType: null,
      counterparty: "REKENING X",
      referenceId: null,
    },
  },

  // ===========================================================================
  // E. DUPLICATE (5 emails: 3 providerMessageId retries + 2 ref collisions)
  // ===========================================================================
  {
    message: makeJagoInflowEmail({
      id: "jago-in-02", // exact retry of jago-in-02
      subject: "Uang masuk ke Kantong Jago-mu",
      receivedAt: "2026-12-01T02:11:00Z",
      fromName: "PT KARYA MANDIRI TEKNOLOGI",
      fromDetail: "BCA • ######",
      toPocket: "MA • #####",
      amountText: "Rp6.500.000",
      dateText: "01 December 2026 09:10 WIB",
      referenceId: "JGO-IN-20261201-001",
    }),
    expectedClassification: "DUPLICATE",
    expectedDuplicateReason: "PROVIDER_MESSAGE_ID",
    groundTruth: {
      amount: 6500000,
      transactionDate: "2026-12-01",
      transactionType: "INCOME",
      counterparty: "PT KARYA MANDIRI TEKNOLOGI",
      referenceId: "JGO-IN-20261201-001",
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-01", // exact retry of jago-out-01
      subject: "Transaksi QRIS Berhasil",
      receivedAt: "2026-12-17T05:20:00Z",
      fromPocket: "1111111",
      toMerchant: "GEGERKALONG AYAM D OKEH",
      merchantDetail: "9360000200430291026",
      amountText: "Rp 12.500",
      dateText: "17 December 2026, 12:19 WIB",
      statusText: "Berhasil",
      qris: {
        acquirer: "PT Bank Mandiri (Persero) Tbk",
        location: "Bandung",
        terminalId: "A01",
        pan: "936005421234567890",
        tip: "Rp 0",
      },
    }),
    expectedClassification: "DUPLICATE",
    expectedDuplicateReason: "PROVIDER_MESSAGE_ID",
    groundTruth: {
      amount: 12500,
      transactionDate: "2026-12-17",
      transactionType: "EXPENSE",
      counterparty: "GEGERKALONG AYAM D OKEH (Bandung)",
      referenceId: "9360000200430291026",
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-out-04", // exact retry of jago-out-04
      subject: "Transfer keluar berhasil",
      receivedAt: "2026-12-04T03:02:00Z",
      fromPocket: "1111111",
      toMerchant: "PLN PRABAYAR PASCABAYAR",
      amountText: "Rp 202.500",
      dateText: "04 December 2026, 10:00 WIB",
      statusText: "Berhasil",
      referenceId: "PLN-20261204-5521",
    }),
    expectedClassification: "DUPLICATE",
    expectedDuplicateReason: "PROVIDER_MESSAGE_ID",
    groundTruth: {
      amount: 202500,
      transactionDate: "2026-12-04",
      transactionType: "EXPENSE",
      counterparty: "PLN PRABAYAR PASCABAYAR",
      referenceId: "PLN-20261204-5521",
    },
  },
  {
    message: makeJagoInflowEmail({
      id: "jago-dup-ref-01", // distinct messageId, same ref/date/amount as jago-in-04
      subject: "Uang masuk ke Kantong Jago-mu (Salinan)",
      receivedAt: "2026-12-04T06:25:00Z",
      fromName: "BUDI SANTOSO",
      fromDetail: "Mandiri • ######",
      toPocket: "MA • #####",
      amountText: "Rp 325.000",
      dateText: "04 Desember 2026, 13:22 WIB",
      referenceId: "TRF-20261204-8821",
    }),
    expectedClassification: "DUPLICATE",
    expectedDuplicateReason: "REFERENCE_COMPOSITE_KEY",
    groundTruth: {
      amount: 325000,
      transactionDate: "2026-12-04",
      transactionType: "INCOME",
      counterparty: "BUDI SANTOSO",
      referenceId: "TRF-20261204-8821",
    },
  },
  {
    message: makeJagoOutflowEmail({
      id: "jago-dup-ref-02", // distinct messageId, same ref/date/amount as jago-out-07
      subject: "Transfer keluar berhasil (Salinan)",
      receivedAt: "2026-12-07T08:44:00Z",
      fromPocket: "1111111",
      toMerchant: "BIZNET NETWORKS HOME",
      amountText: "Rp 375.000",
      dateText: "07 December 2026, 15:40 WIB",
      statusText: "Berhasil",
      referenceId: "BIZ-20261207-3310",
    }),
    expectedClassification: "DUPLICATE",
    expectedDuplicateReason: "REFERENCE_COMPOSITE_KEY",
    groundTruth: {
      amount: 375000,
      transactionDate: "2026-12-07",
      transactionType: "EXPENSE",
      counterparty: "BIZNET NETWORKS HOME",
      referenceId: "BIZ-20261207-3310",
    },
  },
];
