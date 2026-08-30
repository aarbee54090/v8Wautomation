import { Redis } from "@upstash/redis";
import logger from "../utils/logger.js";

/**
 * redis.js — Upstash Redis via REST API, with automatic multi-tier fallback
 * ---------------------------------------------------------------------------
 * Used by dedupService and rateLimiter — both run on EVERY incoming
 * message before it even reaches the buffer. If a tier's request quota
 * is exhausted (or any other error), this automatically cascades to the
 * next configured tier — so messages never get silently dropped just
 * because one account hit its limit.
 *
 * .env required:
 *   UPSTASH_REDIS_URL / UPSTASH_REDIS_TOKEN       (primary, required)
 *   UPSTASH_REDIS_URL_2 / UPSTASH_REDIS_TOKEN_2   (secondary, optional)
 *   UPSTASH_REDIS_URL_3 / UPSTASH_REDIS_TOKEN_3   (tertiary, optional)
 */

if (!process.env.UPSTASH_REDIS_URL || !process.env.UPSTASH_REDIS_TOKEN) {
  throw new Error("❌ UPSTASH_REDIS_URL or UPSTASH_REDIS_TOKEN missing in .env");
}

const primary = new Redis({
  url:   process.env.UPSTASH_REDIS_URL,
  token: process.env.UPSTASH_REDIS_TOKEN,
});

const secondary = (process.env.UPSTASH_REDIS_URL_2 && process.env.UPSTASH_REDIS_TOKEN_2)
  ? new Redis({ url: process.env.UPSTASH_REDIS_URL_2, token: process.env.UPSTASH_REDIS_TOKEN_2 })
  : null;

const tertiary = (process.env.UPSTASH_REDIS_URL_3 && process.env.UPSTASH_REDIS_TOKEN_3)
  ? new Redis({ url: process.env.UPSTASH_REDIS_URL_3, token: process.env.UPSTASH_REDIS_TOKEN_3 })
  : null;

// Ordered list — only includes tiers that are actually configured.
const tiers = [
  { name: "primary", client: primary },
  ...(secondary ? [{ name: "secondary", client: secondary }] : []),
  ...(tertiary ? [{ name: "tertiary", client: tertiary }] : []),
];

const STICKY_FALLBACK_MS = 4 * 60 * 60 * 1000; // 4 hours

let activeTier = 0; // index into `tiers` currently being used
let failedAt = 0;

// Tries the current tier first (starting at primary); on any error,
// cascades through the remaining configured tiers in order. Once a
// fallback happens, stays on that tier for a minimum of 4 hours before
// retrying earlier tiers — instead of wasting a doomed request against
// an exhausted account on every single message.
const withFallback = async (opName, fn) => {
  const stickyActive = activeTier > 0 && Date.now() - failedAt < STICKY_FALLBACK_MS;
  const startTier = stickyActive ? activeTier : 0;

  let lastErr;
  for (let i = startTier; i < tiers.length; i++) {
    try {
      const result = await fn(tiers[i].client);

      if (i !== activeTier) {
        if (i === 0) {
          logger.info("✅ Primary Redis account recovered — switched back");
        } else {
          logger.warn(`⚠️ Falling back to ${tiers[i].name} Redis account (${opName}) — sticking with it for at least 4 hours`);
        }
        activeTier = i;
        failedAt = Date.now();
      }

      return result;
    } catch (err) {
      lastErr = err;
      // try the next configured tier
    }
  }

  throw lastErr;
};

logger.info(`✅ Redis connected (Upstash REST) — ${tiers.length} tier(s) configured`);

// Exposes current fallback state — powers the System Panel's Redis
// status card, so tier switches are visible without reading logs.
export const getRedisStatus = () => {
  const stickyActive = activeTier > 0 && Date.now() - failedAt < STICKY_FALLBACK_MS;
  return {
    tiers: tiers.map((t) => t.name),
    activeTier: tiers[activeTier]?.name || "primary",
    sticky: stickyActive,
    stickyUntil: stickyActive ? new Date(failedAt + STICKY_FALLBACK_MS).toISOString() : null,
  };
};

// Same call signatures as before — rateLimiter.js and dedupService.js
// need zero changes, the fallback is invisible to them.
export default {
  incr:   (key)              => withFallback("incr",   (client) => client.incr(key)),
  expire: (key, seconds)     => withFallback("expire", (client) => client.expire(key, seconds)),
  set:    (key, value, opts) => withFallback("set",    (client) => client.set(key, value, opts)),
};