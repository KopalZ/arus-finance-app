import type { FeatureFlags } from "../types/integration";

/**
 * Phase 1 static feature flags.
 * In future phases, Gmail availability is governed by server-side feature flags
 * and authorization policies rather than hardcoded email allowlists.
 */
export const PHASE_1_FEATURES: FeatureFlags = {
  gmailIntegrationEnabled: false,
  gmailRolloutStage: "disabled",
};
