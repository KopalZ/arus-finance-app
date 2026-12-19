import type {
  EmailFetchOptions,
  IEmailProviderAdapter,
  RawEmailMessage,
} from "../types";

export interface GmailAdapterConfig {
  /** Short-lived read-only OAuth2 access token (`gmail.readonly`) injected server-side. */
  accessToken: string;
  /** Optional custom fetch implementation for unit testing / Edge runtime compatibility. */
  fetchImpl?: typeof fetch;
  /** Default Gmail sender query filter. */
  defaultQuery?: string;
}

interface GmailMessageListResponse {
  messages?: Array<{ id: string; threadId?: string }>;
}

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailMessagePart[];
}

interface GmailMessageDetailResponse {
  id: string;
  internalDate?: string;
  payload?: {
    mimeType?: string;
    headers?: GmailHeader[];
    body?: { data?: string };
    parts?: GmailMessagePart[];
  };
}

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(`${normalized}${padding}`);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

/**
 * Lightweight HTML-to-plain-text stripper preserving block line breaks
 * so key-value email layouts remain parseable when text/plain is absent.
 */
export function stripHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<\/(td|th)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&bull;/gi, "•")
    .replace(/&#8226;/gi, "•")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractPartText(part: GmailMessagePart | undefined, mimeType: string): string | null {
  if (!part) return null;
  if (part.mimeType === mimeType && part.body?.data) {
    return decodeBase64Url(part.body.data);
  }
  if (part.parts) {
    for (const child of part.parts) {
      const found = extractPartText(child, mimeType);
      if (found) return found;
    }
  }
  return null;
}

function getHeader(headers: readonly GmailHeader[] | undefined, name: string): string {
  const target = name.toLowerCase();
  return headers?.find((header) => header.name?.toLowerCase() === target)?.value ?? "";
}

/**
 * Gmail REST API v1 read-only adapter (`gmail.readonly` scope).
 * Intended to execute in a trusted server/Edge Function context — never pass
 * long-lived refresh tokens or client secrets into browser code.
 */
export class GmailReadOnlyAdapter implements IEmailProviderAdapter {
  readonly providerName = "GMAIL_READONLY";
  private readonly accessToken: string;
  private readonly fetchImpl: typeof fetch;
  private readonly defaultQuery: string;

  constructor(config: GmailAdapterConfig) {
    if (!config.accessToken.trim()) {
      throw new Error("Gmail accessToken wajib disediakan oleh server.");
    }
    this.accessToken = config.accessToken;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.defaultQuery = config.defaultQuery ?? "from:@jago.com";
  }

  async listMessages(options: EmailFetchOptions = {}): Promise<RawEmailMessage[]> {
    const query = options.query ?? this.defaultQuery;
    const maxResults = options.maxResults ?? 50;
    const listUrl = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    listUrl.searchParams.set("q", query);
    listUrl.searchParams.set("maxResults", String(maxResults));

    const headers = { Authorization: `Bearer ${this.accessToken}` };
    const listResponse = await this.fetchImpl(listUrl.toString(), { headers });
    if (!listResponse.ok) {
      throw new Error(`Gagal mengambil daftar email Gmail (${listResponse.status}).`);
    }

    const listData = (await listResponse.json()) as GmailMessageListResponse;
    const messageIds = listData.messages ?? [];
    const results: RawEmailMessage[] = [];

    for (const stub of messageIds) {
      const detailUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(stub.id)}?format=full`;
      const detailResponse = await this.fetchImpl(detailUrl, { headers });
      if (!detailResponse.ok) {
        throw new Error(`Gagal mengambil detail email Gmail ${stub.id} (${detailResponse.status}).`);
      }

      const detail = (await detailResponse.json()) as GmailMessageDetailResponse;
      const plainBody = extractPartText(detail.payload, "text/plain");
      const htmlBody = extractPartText(detail.payload, "text/html");
      const bodyText = plainBody?.trim() || (htmlBody ? stripHtmlToText(htmlBody) : "");
      const internalMs = detail.internalDate ? Number(detail.internalDate) : NaN;
      const receivedAt = Number.isFinite(internalMs)
        ? new Date(internalMs).toISOString()
        : getHeader(detail.payload?.headers, "Date") || new Date().toISOString();

      results.push({
        providerMessageId: detail.id,
        sender: getHeader(detail.payload?.headers, "From"),
        subject: getHeader(detail.payload?.headers, "Subject"),
        receivedAt,
        bodyText,
        bodyHtml: htmlBody ?? undefined,
      });
    }

    return results;
  }
}

/**
 * Deterministic offline adapter for evaluation corpora and unit tests.
 */
export class FixtureEmailAdapter implements IEmailProviderAdapter {
  readonly providerName = "FIXTURE_OFFLINE";
  private readonly messages: readonly RawEmailMessage[];

  constructor(messages: readonly RawEmailMessage[]) {
    this.messages = messages.map((msg) => ({ ...msg }));
  }

  async listMessages(options: EmailFetchOptions = {}): Promise<RawEmailMessage[]> {
    const query = options.query?.trim().toLowerCase() ?? "";
    const maxResults = options.maxResults ?? this.messages.length;
    const filtered = query
      ? this.messages.filter(
          (msg) =>
            msg.sender.toLowerCase().includes(query) ||
            msg.subject.toLowerCase().includes(query) ||
            msg.bodyText.toLowerCase().includes(query)
        )
      : this.messages;

    return filtered.slice(0, maxResults).map((msg) => ({ ...msg }));
  }
}
