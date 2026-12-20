// Supabase Edge Function: ai-advisor (Deno runtime)
// Provides PII-free financial insight generation (cached) and interactive chat
// backed by Google Gemini REST API with strict JWT auth, RLS data reads,
// deterministic BigInt-cent aggregation, and per-user daily quotas.

import { createClient } from "npm:@supabase/supabase-js@2";

const DEFAULT_ALLOWED_ORIGINS = [
  "https://arus-finance-app.pages.dev",
  "http://localhost:5173",
];
const PERIOD_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_CHAT_MESSAGE_LENGTH = 600;
const MAX_CHAT_HISTORY_ITEMS = 6;
const MAX_RECENT_TRANSACTIONS = 15;
const MAX_NOTE_LENGTH = 60;

type InsightStatus = "SEHAT" | "WASPADA" | "PERLU_PERHATIAN";

interface InsightPayload {
  status: InsightStatus;
  headline: string;
  highlights: string[];
  recommendations: string[];
  disclaimer: string;
}

interface ChatHistoryItem {
  role: "user" | "model";
  text: string;
}

interface AccountRow {
  id: string;
  opening_balance: string | number | null;
  opening_balance_date: string | null;
  is_active: boolean;
}

interface CategoryRow {
  id: string;
  name: string;
}

interface TransactionRow {
  transaction_type: "INCOME" | "EXPENSE" | "TRANSFER";
  amount: string | number;
  transaction_date: string;
  description: string | null;
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  notes: string | null;
  deleted_at: string | null;
}

interface AdjustmentRow {
  account_id: string;
  amount_delta: string | number;
  effective_date: string;
}

function getCorsHeaders(origin: string | null): Record<string, string> {
  const configured = Deno.env.get("ALLOWED_ORIGINS");
  const allowedList = configured
    ? configured.split(",").map((item) => item.trim()).filter(Boolean)
    : DEFAULT_ALLOWED_ORIGINS;

  const allowOrigin =
    origin && allowedList.includes(origin) ? origin : allowedList[0] ?? DEFAULT_ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function getJakartaDateString(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getPreviousMonthKey(periodMonth: string): string {
  const [yearStr, monthStr] = periodMonth.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (month === 1) {
    return `${String(year - 1).padStart(4, "0")}-12`;
  }
  return `${String(year).padStart(4, "0")}-${String(month - 1).padStart(2, "0")}`;
}

function toCents(value: string | number): bigint {
  const numeric = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(numeric)) return 0n;
  return BigInt(Math.round(numeric * 100));
}

function fromCents(cents: bigint): number {
  return Number(cents) / 100;
}

function maskSensitiveDigits(text: string): string {
  return text.replace(/(?:\d[ -]?){7,}\d/g, (match) => {
    // Preserve ISO calendar dates (YYYY-MM-DD) while masking account/card/phone numbers.
    if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(match)) {
      return match;
    }
    const digitsOnly = match.replace(/\D/g, "");
    return digitsOnly.length >= 8 ? "[disamarkan]" : match;
  });
}

function sanitizeNote(raw: string | null): string {
  if (!raw) return "";
  const masked = maskSensitiveDigits(raw.replace(/\s+/g, " ").trim());
  if (masked.length <= MAX_NOTE_LENGTH) return masked;
  return `${masked.slice(0, MAX_NOTE_LENGTH - 1)}…`;
}

function buildAnonymizedSnapshot(params: {
  periodMonth: string;
  accounts: readonly AccountRow[];
  categories: readonly CategoryRow[];
  transactions: readonly TransactionRow[];
  adjustments: readonly AdjustmentRow[];
}) {
  const categoryNameById = new Map(params.categories.map((cat) => [cat.id, cat.name]));
  const activeAccounts = params.accounts.filter((acc) => acc.is_active);
  const activeTransactions = params.transactions.filter((tx) => tx.deleted_at === null);

  let totalKnownAssetsCents = 0n;
  let knownAccountCount = 0;
  let unknownAccountCount = 0;

  for (const account of activeAccounts) {
    if (account.opening_balance === null || account.opening_balance_date === null) {
      unknownAccountCount += 1;
      continue;
    }

    let balCents = toCents(account.opening_balance);
    const openingDate = account.opening_balance_date;

    for (const tx of activeTransactions) {
      if (tx.transaction_date < openingDate) continue;
      const amtCents = toCents(tx.amount);
      if (tx.transaction_type === "INCOME" && tx.account_id === account.id) {
        balCents += amtCents;
      } else if (tx.transaction_type === "EXPENSE" && tx.account_id === account.id) {
        balCents -= amtCents;
      } else if (tx.transaction_type === "TRANSFER") {
        if (tx.account_id === account.id) balCents -= amtCents;
        if (tx.destination_account_id === account.id) balCents += amtCents;
      }
    }

    for (const adj of params.adjustments) {
      if (adj.account_id !== account.id) continue;
      if (adj.effective_date < openingDate) continue;
      balCents += toCents(adj.amount_delta);
    }

    totalKnownAssetsCents += balCents;
    knownAccountCount += 1;
  }

  let incomeCents = 0n;
  let expenseCents = 0n;
  const expenseByCategory = new Map<string, bigint>();
  const periodTxs: TransactionRow[] = [];

  const prevMonth = getPreviousMonthKey(params.periodMonth);
  let prevIncomeCents = 0n;
  let prevExpenseCents = 0n;

  for (const tx of activeTransactions) {
    const monthKey = tx.transaction_date.slice(0, 7);
    const amtCents = toCents(tx.amount);

    if (monthKey === params.periodMonth) {
      periodTxs.push(tx);
      if (tx.transaction_type === "INCOME") {
        incomeCents += amtCents;
      } else if (tx.transaction_type === "EXPENSE") {
        expenseCents += amtCents;
        const catName = tx.category_id
          ? categoryNameById.get(tx.category_id) ?? "Lainnya"
          : "Lainnya";
        expenseByCategory.set(catName, (expenseByCategory.get(catName) ?? 0n) + amtCents);
      }
    } else if (monthKey === prevMonth) {
      if (tx.transaction_type === "INCOME") prevIncomeCents += amtCents;
      else if (tx.transaction_type === "EXPENSE") prevExpenseCents += amtCents;
    }
  }

  const netCashFlowCents = incomeCents - expenseCents;
  const savingsRatePct =
    incomeCents > 0n
      ? Math.round((Number(netCashFlowCents) / Number(incomeCents)) * 100)
      : null;

  const expenseBreakdown = Array.from(expenseByCategory.entries())
    .map(([categoryName, totalCents]) => ({
      categoryName,
      totalIdr: fromCents(totalCents),
      percentage:
        expenseCents > 0n ? Number(((Number(totalCents) / Number(expenseCents)) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.totalIdr - a.totalIdr);

  const recentTransactions = periodTxs
    .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date))
    .slice(0, MAX_RECENT_TRANSACTIONS)
    .map((tx) => ({
      date: tx.transaction_date,
      type: tx.transaction_type,
      category:
        tx.transaction_type === "TRANSFER"
          ? "Transfer"
          : tx.category_id
            ? categoryNameById.get(tx.category_id) ?? "Lainnya"
            : "Lainnya",
      amountIdr: fromCents(toCents(tx.amount)),
      note: sanitizeNote(tx.description || tx.notes),
    }));

  const hasPreviousMonth = prevIncomeCents > 0n || prevExpenseCents > 0n;

  return {
    periodMonth: params.periodMonth,
    currency: "IDR",
    totalKnownAssetsIdr: fromCents(totalKnownAssetsCents),
    knownAccountCount,
    unknownAccountCount,
    monthlyIncomeIdr: fromCents(incomeCents),
    monthlyExpensesIdr: fromCents(expenseCents),
    netCashFlowIdr: fromCents(netCashFlowCents),
    savingsRatePct,
    expenseBreakdown,
    previousMonthComparison: hasPreviousMonth
      ? {
          periodMonth: prevMonth,
          incomeIdr: fromCents(prevIncomeCents),
          expensesIdr: fromCents(prevExpenseCents),
          netCashFlowIdr: fromCents(prevIncomeCents - prevExpenseCents),
          expenseDeltaIdr: fromCents(expenseCents - prevExpenseCents),
        }
      : null,
    recentTransactions,
  };
}

function validateInsightPayload(raw: unknown): InsightPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const status = obj.status;
  if (status !== "SEHAT" && status !== "WASPADA" && status !== "PERLU_PERHATIAN") {
    return null;
  }
  const headline = typeof obj.headline === "string" ? obj.headline.trim() : "";
  const highlights = Array.isArray(obj.highlights)
    ? obj.highlights.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 5)
    : [];
  const recommendations = Array.isArray(obj.recommendations)
    ? obj.recommendations
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .slice(0, 5)
    : [];
  const disclaimer =
    typeof obj.disclaimer === "string" && obj.disclaimer.trim().length > 0
      ? obj.disclaimer.trim()
      : "Analisis bersifat edukatif dan bukan nasihat keuangan atau investasi berlisensi.";

  if (!headline || highlights.length === 0 || recommendations.length === 0) {
    return null;
  }
  return { status, headline, highlights, recommendations, disclaimer };
}

async function callGeminiApi(params: {
  apiKey: string;
  model: string;
  body: Record<string, unknown>;
}): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": params.apiKey,
    },
    body: JSON.stringify(params.body),
  });

  if (!response.ok) {
    throw new Error(`Gemini API gagal dengan status ${response.status}.`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const text = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text ?? "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("Respons dari layanan AI kosong.");
  }
  return text;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req.headers.get("Origin"));

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Metode HTTP tidak didukung." }, 405, corsHeaders);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return jsonResponse(
      { error: "Sesi autentikasi tidak ditemukan. Silakan masuk kembali.", code: "UNAUTHORIZED" },
      401,
      corsHeaders
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey =
    Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");

  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse(
      { error: "Konfigurasi Supabase server belum lengkap.", code: "SERVER_MISCONFIGURED" },
      500,
      corsHeaders
    );
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return jsonResponse(
      { error: "Token autentikasi tidak valid atau kedaluwarsa.", code: "UNAUTHORIZED" },
      401,
      corsHeaders
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Body JSON tidak valid.", code: "BAD_REQUEST" }, 400, corsHeaders);
  }

  const mode = body.mode;
  const periodMonth = typeof body.periodMonth === "string" ? body.periodMonth.trim() : "";

  if ((mode !== "insight" && mode !== "chat") || !PERIOD_MONTH_REGEX.test(periodMonth)) {
    return jsonResponse(
      { error: "Parameter mode atau periodMonth (YYYY-MM) tidak valid.", code: "BAD_REQUEST" },
      400,
      corsHeaders
    );
  }

  const dailyLimit = Math.max(1, Number(Deno.env.get("AI_DAILY_LIMIT") ?? "15") || 15);
  const usageDate = getJakartaDateString();

  const { count: usedTodayRaw, error: usageCountErr } = await supabase
    .from("ai_advisor_usage")
    .select("id", { count: "exact", head: true })
    .eq("usage_date", usageDate);

  if (usageCountErr) {
    return jsonResponse(
      { error: "Gagal memeriksa kuota harian AI.", code: "USAGE_QUERY_FAILED" },
      500,
      corsHeaders
    );
  }

  const usedToday = usedTodayRaw ?? 0;
  const remainingBefore = Math.max(0, dailyLimit - usedToday);

  // For insight mode, return cached analysis before checking API key or quota.
  if (mode === "insight" && body.forceRefresh !== true) {
    const { data: cachedRow } = await supabase
      .from("ai_monthly_insights")
      .select("payload, updated_at")
      .eq("period_month", periodMonth)
      .maybeSingle();

    const parsedCache = cachedRow ? validateInsightPayload(cachedRow.payload) : null;
    if (parsedCache) {
      return jsonResponse(
        {
          insight: parsedCache,
          cached: true,
          updatedAt: cachedRow?.updated_at ?? null,
          remainingQuota: remainingBefore,
        },
        200,
        corsHeaders
      );
    }
  }

  const geminiApiKey = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!geminiApiKey) {
    return jsonResponse(
      {
        error: "Asisten AI belum diaktifkan oleh administrator server.",
        code: "AI_NOT_CONFIGURED",
        remainingQuota: remainingBefore,
      },
      503,
      corsHeaders
    );
  }

  if (usedToday >= dailyLimit) {
    return jsonResponse(
      {
        error: `Kuota harian Asisten AI (${dailyLimit} permintaan/hari) sudah tercapai. Silakan coba lagi besok.`,
        code: "QUOTA_EXCEEDED",
        remainingQuota: 0,
      },
      429,
      corsHeaders
    );
  }

  const [accountsRes, categoriesRes, transactionsRes, adjustmentsRes] = await Promise.all([
    supabase
      .from("accounts")
      .select("id, opening_balance, opening_balance_date, is_active"),
    supabase.from("categories").select("id, name"),
    supabase
      .from("transactions")
      .select(
        "transaction_type, amount, transaction_date, description, account_id, destination_account_id, category_id, notes, deleted_at"
      ),
    supabase.from("account_adjustments").select("account_id, amount_delta, effective_date"),
  ]);

  if (accountsRes.error || categoriesRes.error || transactionsRes.error || adjustmentsRes.error) {
    return jsonResponse(
      { error: "Gagal memuat ringkasan keuangan untuk analisis AI.", code: "DATA_QUERY_FAILED" },
      500,
      corsHeaders
    );
  }

  const snapshot = buildAnonymizedSnapshot({
    periodMonth,
    accounts: (accountsRes.data ?? []) as AccountRow[],
    categories: (categoriesRes.data ?? []) as CategoryRow[],
    transactions: (transactionsRes.data ?? []) as TransactionRow[],
    adjustments: (adjustmentsRes.data ?? []) as AdjustmentRow[],
  });

  const model = Deno.env.get("GEMINI_MODEL")?.trim() || "gemini-2.5-flash";

  try {
    if (mode === "insight") {
      const prompt = [
        "Analisis ringkasan keuangan pribadi bulanan berikut (tanpa PII, mata uang IDR):",
        JSON.stringify(snapshot),
        "",
        "Kembalikan JSON valid dengan skema persis:",
        '{"status":"SEHAT"|"WASPADA"|"PERLU_PERHATIAN","headline":"string singkat","highlights":["2-4 poin fakta angka dari konteks"],"recommendations":["2-4 langkah praktis konkret"],"disclaimer":"1 kalimat disclaimer edukatif non-berlisensi"}',
        "Gunakan Bahasa Indonesia yang tenang, objektif, dan ringkas. Jangan mengarang angka atau transaksi di luar JSON konteks.",
      ].join("\n");

      const rawText = await callGeminiApi({
        apiKey: geminiApiKey,
        model,
        body: {
          systemInstruction: {
            parts: [
              {
                text: "Anda adalah asisten edukasi keuangan pribadi Arus. Gunakan hanya angka dari konteks JSON deterministik. Jangan pernah memberi nasihat investasi berlisensi.",
              },
            ],
          },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.3,
          },
        },
      });

      const parsedInsight = validateInsightPayload(JSON.parse(rawText));
      if (!parsedInsight) {
        return jsonResponse(
          { error: "Format analisis AI tidak sesuai skema yang diharapkan.", code: "AI_BAD_OUTPUT" },
          502,
          corsHeaders
        );
      }

      const nowIso = new Date().toISOString();
      // Use explicit update-then-insert so column-level GRANTs (no client write
      // to user_id or updated_at) are strictly respected.
      const { data: updatedRows } = await supabase
        .from("ai_monthly_insights")
        .update({ payload: parsedInsight })
        .eq("period_month", periodMonth)
        .select("updated_at");

      let savedUpdatedAt = nowIso;
      if (!updatedRows || updatedRows.length === 0) {
        const { data: insertedRow } = await supabase
          .from("ai_monthly_insights")
          .insert({
            period_month: periodMonth,
            payload: parsedInsight,
          })
          .select("updated_at")
          .single();
        if (insertedRow?.updated_at) {
          savedUpdatedAt = insertedRow.updated_at;
        }
      } else if (updatedRows[0]?.updated_at) {
        savedUpdatedAt = updatedRows[0].updated_at;
      }

      await supabase.from("ai_advisor_usage").insert({
        usage_date: usageDate,
        mode: "insight",
      });

      return jsonResponse(
        {
          insight: parsedInsight,
          cached: false,
          updatedAt: savedUpdatedAt,
          remainingQuota: Math.max(0, remainingBefore - 1),
        },
        200,
        corsHeaders
      );
    }

    // Chat mode
    const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
    if (!rawMessage) {
      return jsonResponse(
        { error: "Pertanyaan tidak boleh kosong.", code: "BAD_REQUEST" },
        400,
        corsHeaders
      );
    }
    if (rawMessage.length > MAX_CHAT_MESSAGE_LENGTH) {
      return jsonResponse(
        {
          error: `Pertanyaan maksimal ${MAX_CHAT_MESSAGE_LENGTH} karakter.`,
          code: "BAD_REQUEST",
        },
        400,
        corsHeaders
      );
    }

    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const history: ChatHistoryItem[] = rawHistory
      .filter(
        (item): item is ChatHistoryItem =>
          Boolean(item) &&
          typeof item === "object" &&
          ((item as Record<string, unknown>).role === "user" ||
            (item as Record<string, unknown>).role === "model") &&
          typeof (item as Record<string, unknown>).text === "string" &&
          ((item as Record<string, unknown>).text as string).trim().length > 0
      )
      .slice(-MAX_CHAT_HISTORY_ITEMS)
      .map((item) => ({
        role: item.role,
        text: maskSensitiveDigits(item.text.trim().slice(0, MAX_CHAT_MESSAGE_LENGTH)),
      }));

    const contents = [
      ...history.map((item) => ({
        role: item.role,
        parts: [{ text: item.text }],
      })),
      {
        role: "user",
        parts: [{ text: maskSensitiveDigits(rawMessage) }],
      },
    ];

    const reply = await callGeminiApi({
      apiKey: geminiApiKey,
      model,
      body: {
        systemInstruction: {
          parts: [
            {
              text: [
                "Anda adalah Asisten AI Keuangan Arus.",
                "Jawab dalam Bahasa Indonesia yang ringkas, jelas, dan praktis (gunakan poin singkat bila membantu).",
                "HANYA gunakan angka dari konteks finansial deterministik di bawah ini; jangan mengarang angka, rekening, atau transaksi yang tidak ada.",
                "Jangan memberikan nasihat investasi berlisensi atau menjanjikan keuntungan.",
                "Berikan langkah konkret berdasarkan pos pengeluaran dan rasio tabungan pengguna.",
                `Konteks finansial teranonimisasi (${periodMonth}): ${JSON.stringify(snapshot)}`,
              ].join("\n"),
            },
          ],
        },
        contents,
        generationConfig: {
          temperature: 0.4,
        },
      },
    });

    await supabase.from("ai_advisor_usage").insert({
      usage_date: usageDate,
      mode: "chat",
    });

    return jsonResponse(
      {
        reply,
        remainingQuota: Math.max(0, remainingBefore - 1),
      },
      200,
      corsHeaders
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Terjadi kesalahan saat menghubungi Asisten AI.";
    return jsonResponse({ error: message, code: "AI_UPSTREAM_ERROR" }, 502, corsHeaders);
  }
});
