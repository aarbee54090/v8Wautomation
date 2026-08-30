/**
 * keyManager.js
 * -------------
 * In-memory key state management.
 * No Redis — fast, zero latency, zero cost.
 * State resets on restart which is fine — rate limits reset every minute anyway.
 *
 * Each key has a health score 0-100:
 *   100 = perfect, never failed, quota fresh
 *     0 = in cooldown or dead
 *
 * Health score formula:
 *   100
 *   - (error_rate_last_10 * 40)     → penalize error-prone keys
 *   - (quota_used_ratio * 30)        → prefer keys with more quota left
 *   - (consecutive_errors * 5)       → penalize keys with recent streaks
 */

import { PROVIDER_CONFIG, getKeySecret } from "./providerConfig.js";
import { classifyError, shouldMarkInvalid, shouldCooldown } from "./errorClassifier.js";
import logger from "../../utils/logger.js";

// ── In-memory state store ─────────────────────────────────────────────
// Map<keyId, KeyState>
const keyStates = new Map();

// ── Key state shape ───────────────────────────────────────────────────
const createKeyState = (keyId, accountId, provider, type, limits) => ({
  keyId,
  accountId,
  provider,
  type,
  status:             "available",  // available | cooldown | invalid
  currentModel:       null,         // model being used right now

  // Quota tracking (resets every minute)
  requestsUsed:       0,
  requestLimit:       limits.requestsPerMinute,
  windowStart:        Date.now(),
  windowMs:           60000,
  cooldownMs:         limits.cooldownMs,

  // Cooldown
  cooldownUntil:      null,

  // Error tracking
  consecutiveErrors:  0,
  recentResults:      [], // last 10: true=success, false=fail

  // Stats
  totalRequests:      0,
  successfulRequests: 0,
  failedRequests:     0,
  lastError:          null,
  lastUsedAt:         null,
});

// ── Initialize all keys on startup ───────────────────────────────────
export const initAllKeys = () => {
  let total = 0;
  for (const config of PROVIDER_CONFIG) {
    for (const account of config.accounts) {
      for (const key of account.keys) {
        const keyId = key.id;
        if (!keyStates.has(keyId)) {
          keyStates.set(
            keyId,
            createKeyState(keyId, account.id, config.provider, config.type, config.limits)
          );
          total++;
        }
      }
    }
  }
  logger.info(`✅ Key Manager initialized ${total} keys in memory`);
};

// ── Reset quota window if expired ────────────────────────────────────
const resetWindowIfExpired = (state) => {
  const now = Date.now();
  if (now - state.windowStart >= state.windowMs) {
    state.requestsUsed = 0;
    state.windowStart  = now;
  }
};

// ── Lift cooldown if expired ──────────────────────────────────────────
const liftCooldownIfExpired = (state) => {
  if (state.status === "cooldown" && state.cooldownUntil <= Date.now()) {
    state.status        = "available";
    state.cooldownUntil = null;
    state.consecutiveErrors = 0;
    logger.info(`✅ Key ${state.keyId} cooldown lifted`);
  }
};

// ── Calculate health score 0-100 ─────────────────────────────────────
const healthScore = (state) => {
  if (state.status === "invalid")  return 0;
  if (state.status === "cooldown") return 0;

  resetWindowIfExpired(state);
  if (state.requestsUsed >= state.requestLimit) return 0;

  const errorRate   = state.recentResults.length > 0
    ? state.recentResults.filter((r) => !r).length / state.recentResults.length
    : 0;

  const quotaRatio  = state.requestsUsed / state.requestLimit;
  const errorStreak = Math.min(state.consecutiveErrors, 5);

  return Math.max(0, Math.round(
    100
    - (errorRate     * 40)
    - (quotaRatio    * 30)
    - (errorStreak   * 5)
  ));
};

// ── Get best available key for provider + type ────────────────────────
export const getAvailableKey = (provider, type) => {
  const config = PROVIDER_CONFIG.find(
    (p) => p.provider === provider && p.type === type
  );
  if (!config) return null;

  // Collect all keys for this provider+type
  const candidates = [];
  for (const account of config.accounts) {
    for (const key of account.keys) {
      const state = keyStates.get(key.id);
      if (!state) continue;

      liftCooldownIfExpired(state);
      resetWindowIfExpired(state);

      const score = healthScore(state);
      if (score > 0) {
        candidates.push({ state, key, account, score });
      }
    }
  }

  if (!candidates.length) return null;

  // Sort by health score descending — pick best
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  // Reserve: increment usage
  best.state.requestsUsed++;
  best.state.totalRequests++;
  best.state.lastUsedAt = Date.now();

  const secret = getKeySecret(best.key.env);
  if (!secret) {
    logger.warn(`⚠️ No secret for key ${best.key.id}`);
    return null;
  }

  return {
    id:        best.key.id,
    env:       best.key.env,
    secret,
    accountId: best.account.id,
    accountCfId: best.account.accountId || null, // Cloudflare account ID
    provider,
    type,
    models:    config.models,
  };
};

// ── Record result after API call ──────────────────────────────────────
export const recordSuccess = (keyId) => {
  const state = keyStates.get(keyId);
  if (!state) return;

  state.successfulRequests++;
  state.consecutiveErrors = 0;
  state.lastError         = null;

  state.recentResults.push(true);
  if (state.recentResults.length > 10) state.recentResults.shift();
};

export const recordFailure = (keyId, err, retryAfterMs = null) => {
  const state = keyStates.get(keyId);
  if (!state) return;

  const errorType = classifyError(err);
  state.failedRequests++;
  state.consecutiveErrors++;
  state.lastError = errorType;

  state.recentResults.push(false);
  if (state.recentResults.length > 10) state.recentResults.shift();

  if (shouldMarkInvalid(errorType)) {
    state.status = "invalid";
    logger.warn(`🚫 Key ${keyId} marked invalid (${errorType})`);
  } else if (shouldCooldown(errorType)) {
    const cooldownMs  = retryAfterMs || state.cooldownMs;
    state.status       = "cooldown";
    state.cooldownUntil = Date.now() + cooldownMs;
    const secs = Math.round(cooldownMs / 1000);
    logger.warn(`⏳ Key ${keyId} cooldown ${secs}s (${errorType})`);
  }

  return errorType;
};

// ── Monitoring ────────────────────────────────────────────────────────
export const getHealthSummary = () => {
  const summary = {};

  for (const config of PROVIDER_CONFIG) {
    const key = `${config.provider}/${config.type}`;
    if (!summary[key]) summary[key] = { available: 0, cooldown: 0, invalid: 0, total: 0 };

    for (const account of config.accounts) {
      for (const k of account.keys) {
        const state = keyStates.get(k.id);
        if (!state) continue;
        liftCooldownIfExpired(state);
        summary[key].total++;
        summary[key][state.status]++;
      }
    }
  }

  return summary;
};

export const getDetailedStatus = () => {
  const result = [];
  for (const [keyId, state] of keyStates.entries()) {
    liftCooldownIfExpired(state);
    const cooldownLeft = state.cooldownUntil
      ? Math.max(0, Math.round((state.cooldownUntil - Date.now()) / 1000))
      : null;

    result.push({
      keyId:              keyId.slice(0, 12) + "...", // mask
      provider:           state.provider,
      type:               state.type,
      status:             state.status,
      healthScore:        healthScore(state),
      requestsUsed:       state.requestsUsed,
      requestLimit:       state.requestLimit,
      cooldownLeftSec:    cooldownLeft,
      consecutiveErrors:  state.consecutiveErrors,
      totalRequests:      state.totalRequests,
      successfulRequests: state.successfulRequests,
      failedRequests:     state.failedRequests,
      lastError:          state.lastError,
    });
  }
  return result;
};
