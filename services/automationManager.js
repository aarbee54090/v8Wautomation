import BotSettings from "../models/BotSettings.js";
import ChatAutomation from "../models/ChatAutomation.js";
import logger from "../utils/logger.js";
import { emitToAll } from "./socketService.js";

/**
 * automationManager.js
 * ---------------------
 * DB-backed (MongoDB) global + per-number automation control.
 * Persists across restarts — previously this was in-memory only.
 *
 * Priority logic:
 *   Global OFF → ALL customers paused (overrides per-number settings)
 *   Global ON  → per-number settings apply
 *   Global ON  + per-number OFF → that number paused
 *   Global ON  + per-number ON  → normal AI processing
 *
 * Cached in memory for CACHE_TTL_MS to avoid a DB hit on every message.
 * clearAutomationCache() forces an immediate refresh and is called by
 * the CRUD routes after any change.
 */

const CACHE_TTL_MS = 15 * 1000; // 15s — automation toggles should feel near-instant
let _globalCache = null;
let _globalCacheLoadedAt = 0;
const _perNumberCache = new Map(); // jid -> { value, loadedAt }

export const clearAutomationCache = (jid = null) => {
  if (jid) {
    _perNumberCache.delete(jid);
  } else {
    _globalCache = null;
    _globalCacheLoadedAt = 0;
    _perNumberCache.clear();
  }
};

// ── Global automation ───────────────────────────────────────────────
export const isGlobalAutomationOn = async () => {
  const isFresh = _globalCache !== null && Date.now() - _globalCacheLoadedAt < CACHE_TTL_MS;
  if (isFresh) return _globalCache;

  const doc = await BotSettings.findByIdAndUpdate(
    "settings",
    { $setOnInsert: { automationEnabled: true } },
    { new: true, upsert: true }
  );

  _globalCache = doc.automationEnabled;
  _globalCacheLoadedAt = Date.now();
  return _globalCache;
};

export const setGlobalAutomation = async (status) => {
  const doc = await BotSettings.findByIdAndUpdate(
    "settings",
    { automationEnabled: status },
    { new: true, upsert: true }
  );

  _globalCache = doc.automationEnabled;
  _globalCacheLoadedAt = Date.now();

  logger.info(`🤖 Global automation: ${status ? "ON ✅" : "OFF ⛔"}`);
  emitToAll("automation_status", {
    global: doc.automationEnabled,
    message: `Global automation turned ${status ? "ON" : "OFF"}`,
  });

  return doc.automationEnabled;
};

// ── Per-number automation ───────────────────────────────────────────
export const getNumberAutomation = async (jid) => {
  const cached = _perNumberCache.get(jid);
  if (cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) return cached.value;

  const doc = await ChatAutomation.findOne({ jid }).lean();
  const value = doc ? doc.automationEnabled : true; // no override = ON by default

  _perNumberCache.set(jid, { value, loadedAt: Date.now() });
  return value;
};

export const setNumberAutomation = async (jid, status) => {
  const doc = await ChatAutomation.findOneAndUpdate(
    { jid },
    { jid, automationEnabled: status },
    { new: true, upsert: true, runValidators: true }
  );

  _perNumberCache.set(jid, { value: doc.automationEnabled, loadedAt: Date.now() });

  logger.info(`🤖 Automation for ${jid}: ${status ? "ON ✅" : "OFF ⛔"}`);
  emitToAll("automation_status", {
    jid,
    automation: doc.automationEnabled,
    message: `Automation for ${jid} turned ${status ? "ON" : "OFF"}`,
  });

  return doc;
};

/**
 * Check if the bot should process a message for a given JID.
 * Combines global + per-number status. Single source of truth —
 * callers no longer need to fetch perNumberStatus themselves.
 */
export const shouldProcess = async (jid) => {
  const globalOn = await isGlobalAutomationOn();
  if (!globalOn) {
    logger.info(`⛔ Global automation OFF — skipping ${jid}`);
    return false;
  }

  const numberOn = await getNumberAutomation(jid);
  if (!numberOn) {
    logger.info(`⛔ Per-number automation OFF — skipping ${jid}`);
    return false;
  }

  return true;
};
