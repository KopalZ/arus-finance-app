export type IntegrationProvider = "gmail";

export type EmailConnectionStatus =
  | "not_connected"
  | "connected"
  | "expired"
  | "revoked";

export type GmailRolloutStage =
  | "disabled"
  | "external_oauth_testing"
  | "public_verified";

/**
 * Frontend-safe view of server-side feature flags and rollout policies.
 * Actual authorization and feature gating are enforced on the backend.
 */
export interface FeatureFlags {
  gmailIntegrationEnabled: boolean;
  gmailRolloutStage: GmailRolloutStage;
}

/**
 * Frontend-safe summary of a user's email connection.
 * Supports multiple email connections per user via `userId` (Supabase user UUID).
 * OAuth access tokens and refresh tokens are stored exclusively on the backend
 * and are never represented or exposed in frontend types.
 */
export interface EmailConnectionSummary {
  id: string;
  userId: string;
  provider: IntegrationProvider;
  accountEmail: string;
  status: EmailConnectionStatus;
  lastSyncedAt?: string;
}
