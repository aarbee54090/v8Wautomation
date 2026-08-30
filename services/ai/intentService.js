/**
 * intentService.js
 * ----------------
 * Uses the new AI Router + Key Manager for intent classification.
 * Same external interface — detectIntent(message) unchanged.
 *
 * Media routing is fully data-driven (see mediaService.js /
 * resolveMediaCategory): each MediaCategory owns its own categoryWords,
 * so adding a new category (e.g. "printing_sample") makes it instantly
 * triggerable — no code change here needed.
 *
 * ActionWord is the single common "customer wants something sent"
 * signal — one shared list (send, pathau, dekhau...), used the same
 * way regardless of product/category. Media is only sent when a
 * message has BOTH an action word AND a specific MediaCategory match
 * (no generic fallback — if no category matches, nothing is sent).
 */

import { generateText } from "./aiRouter.js";
import ActionWord from "../../models/ActionWord.js";
import { resolveMediaCategory } from "../mediaService.js";
import { buildPrompt } from "../../prompt/systemPrompt.js";
import logger from "../../utils/logger.js";

// ── In-memory keyword cache ─────────────────────────────────────────
const CACHE_TTL_MS = 60 * 1000; // 1 minute
let _cache = null; // { actionWords: [...] }
let _cacheLoadedAt = 0;

export const clearKeywordCache = () => {
  _cache = null;
  _cacheLoadedAt = 0;
};

const loadKeywords = async () => {
  const isFresh = _cache && Date.now() - _cacheLoadedAt < CACHE_TTL_MS;
  if (isFresh) return _cache;

  try {
    const actionRows = await ActionWord.find().lean();
    _cache = { actionWords: actionRows.map((r) => r.word) };
    _cacheLoadedAt = Date.now();
  } catch (err) {
    logger.warn(`⚠️ Failed to load action words, using last known cache: ${err.message}`);
    _cache = _cache || { actionWords: [] };
  }

  return _cache;
};

const hasWord = (msg, words = []) => words.some((w) => msg.includes(w));

/**
 * resolveMedia
 * ------------
 * Returns { needsMedia, category } for an incoming message.
 * needsMedia = message has an action word AND matches a specific
 * MediaCategory's own categoryWords. No category match = no media,
 * regardless of action words present.
 */
export const resolveMedia = async (message) => {
  const kw = await loadKeywords();
  const lower = message.toLowerCase();

  const hasAction = hasWord(lower, kw.actionWords);
  if (!hasAction) return { needsMedia: false, category: null };

  const category = await resolveMediaCategory(message);
  return { needsMedia: !!category, category };
};

// ── System prompt — assembled live from DB (purpose: intent_classifier).
// The JSON-format contract is locked (see promptBootstrap.js); business
// wording (intent meanings, examples, tone) is fully CRUD via /api/prompt.

// ── Fallback ──────────────────────────────────────────────────────────
const fallback = (needsMedia, category) => ({
  intent: "general", product: null, needs_media: needsMedia, media_category: category,
  extracted: { quantity: null, quality: null, color: null, size: null },
});

// ── detectIntent ──────────────────────────────────────────────────────
export const detectIntent = async (message) => {
  const { needsMedia, category } = await resolveMedia(message);

  logger.info(`🔍 Keyword: needs_media=${needsMedia} | category=${category ?? "(none — fallback to product)"}`);

  const systemPrompt = await buildPrompt("intent_classifier");
  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user",   content: message },
  ];

  try {
    const raw = await generateText(messages, 150, 0);
    if (!raw) throw new Error("No response");

    const clean = raw.replace(/```json|```/g, "").trim();
    let parsed;
    try {
      parsed = JSON.parse(clean);
    } catch {
      const match = clean.match(/\{[\s\S]*\}/);
      if (!match) throw new Error("No JSON object found in response");
      parsed = JSON.parse(match[0]);
    }
    const validIntents = ["browse_product", "request_design", "give_info", "payment", "general"];
    if (!validIntents.includes(parsed.intent)) parsed.intent = "general";

    parsed.needs_media = needsMedia;
    parsed.media_category = category;

    logger.info(`✅ Intent: ${parsed.intent} | product: ${parsed.product}`);
    return parsed;
  } catch (err) {
    logger.warn(`⚠️ Intent detection failed: ${err.message} — using keyword fallback`);
    return fallback(needsMedia, category);
  }
};
