import { getSock, sendMessage } from "./whatsappService.js";
import MediaCategory from "../models/MediaCategory.js";
import logger from "../utils/logger.js";

/**
 * mediaService.js
 * ---------------
 * Media catalog (design samples, payment QR, location link, printing
 * samples, or anything else you add) lives in MongoDB (MediaCategory
 * model) and is CRUD-editable via /api/media.
 *
 * Routing is fully data-driven: each category owns its own
 * categoryWords array. resolveMediaCategory(message) checks the
 * message against every active category's words and returns the best
 * match — add a brand new category with its own words and it's
 * instantly triggerable, no code change required.
 *
 * Cached in memory for CACHE_TTL_MS; clearMediaCache() forces a refresh
 * and is called automatically by the CRUD routes after any change.
 */

const CACHE_TTL_MS = 60 * 1000; // 1 minute
let _cache = null;          // { [category]: { caption, images: [...], categoryWords: [...] } }
let _cacheLoadedAt = 0;

export const clearMediaCache = () => {
  _cache = null;
  _cacheLoadedAt = 0;
};

const loadCatalog = async () => {
  const isFresh = _cache && Date.now() - _cacheLoadedAt < CACHE_TTL_MS;
  if (isFresh) return _cache;

  try {
    const items = await MediaCategory.find({ isActive: true }).lean();
    const catalog = {};
    for (const item of items) {
      catalog[item.category] = {
        caption: item.caption,
        images: item.images,
        categoryWords: item.categoryWords || [],
      };
    }
    _cache = catalog;
    _cacheLoadedAt = Date.now();
  } catch (err) {
    logger.warn(`⚠️ Failed to load media catalog, using last known cache: ${err.message}`);
    _cache = _cache || {};
  }

  return _cache;
};

export const getMediaForIntent = async (category) => {
  if (!category) return null;
  const catalog = await loadCatalog();
  return catalog[category.toLowerCase().trim()] || null;
};

/**
 * resolveMediaCategory
 * ---------------------
 * Checks a message against every active category's categoryWords and
 * returns the best-matching category name, or null if nothing matches.
 * "Best" = the longest matching word wins, so a specific phrase like
 * "printing sample" beats a shorter generic word like "sample".
 */
export const resolveMediaCategory = async (message) => {
  const catalog = await loadCatalog();
  const lower = message.toLowerCase();

  let best = null; // { category, wordLength }

  for (const [category, data] of Object.entries(catalog)) {
    for (const word of data.categoryWords) {
      if (lower.includes(word) && (!best || word.length > best.wordLength)) {
        best = { category, wordLength: word.length };
      }
    }
  }

  return best?.category || null;
};

/**
 * sendMediaForIntent
 * -------------------
 * If the category has images → sends them one by one, caption on the
 * first image (design samples, payment QR, etc).
 * If the category has NO images but has a caption → sends the caption
 * as a plain text message (e.g. "location" carrying a Google Maps link).
 */
export const sendMediaForIntent = async (jid, category) => {
  const media = await getMediaForIntent(category);
  if (!media) return;

  if (!media.images.length) {
    if (media.caption) {
      await sendMessage(jid, media.caption);
      logger.info(`💬 Sent text-only media for: ${category}`);
    }
    return;
  }

  const sock = getSock();

  try {
    logger.info(`📸 Sending ${media.images.length} image(s) for: ${category}`);

    for (let i = 0; i < media.images.length; i++) {
      await sock.sendMessage(jid, {
        image: { url: media.images[i] },
        caption: i === 0 ? media.caption : undefined,
      });
      await new Promise((res) => setTimeout(res, 1000));
    }

    logger.info(`✅ Media sent for: ${category}`);
  } catch (err) {
    logger.error(`❌ Failed to send media for ${category}: ${err.message}`);

    // Never leave the customer with total silence just because the
    // images failed to send — this was previously caught and only
    // logged, meaning zero reply AND the job still got marked as
    // "replied" (no retry, no fallback, nothing). Send a text
    // explanation instead so they at least know something's up.
    try {
      await sendMessage(
        jid,
        "Sorry sir, image pathauna ali samasya bhayo 🙏 Feri try garnus, ki team le chaadai follow up garne cha."
      );
    } catch (notifyErr) {
      logger.error(`❌ Also failed to send fallback text for ${category}: ${notifyErr.message}`);
    }
  }
};