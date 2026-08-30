import logger from "../utils/logger.js";
import LidMapping from "../models/LidMapping.js";

/**
 * jidResolver.js
 * --------------
 * Resolves a message's sender JID, handling WhatsApp's @lid (Linked ID)
 * privacy identifiers. @lid is a platform-wide privacy feature (not a
 * Baileys bug) — WhatsApp masks a contact's real phone number for
 * certain accounts. There is no official, guaranteed way to reverse
 * this; this module tries the legitimate mechanisms available and gives
 * up cleanly if none work — it never guesses or fabricates a number.
 *
 * Scope note: group messages are excluded from this resolver entirely.
 * A group's own JID (...@g.us) is never itself @lid — only an
 * individual PARTICIPANT within a group can be masked, and that
 * doesn't block replying to the group. This resolver only handles the
 * case that actually blocks processing: a DIRECT/individual chat where
 * the sender's own top-level identity (msg.key.remoteJid) is masked,
 * leaving no JID to reply to at all.
 *
 * Resolution order:
 *   0. Our OWN persistent mapping (models/LidMapping.js) — checked
 *      first. Real-world evidence showed the SAME LID identity flipping
 *      between "resolves" and "fails" across different message
 *      redeliveries within one session — Baileys' internal cache isn't
 *      reliably sticky even for mappings it already confirmed minutes
 *      earlier. Once WE'VE confirmed a mapping once, we never gamble
 *      on Baileys' cache for that identity again.
 *   1. Fields Baileys sometimes already includes directly on the
 *      message event (senderPn, remoteJidAlt) — free, no extra call.
 *   2. sock.signalRepository.lidMapping.getPNForLID() — Baileys' own
 *      cache of mappings it's learned from prior wire traffic. NOT a
 *      live resolution query — only succeeds if Baileys has already
 *      seen this exact LID↔PN pair. Guarded since this API isn't
 *      present in every Baileys version.
 *
 * Any successful resolution from attempt 1 or 2 is saved to our own
 * mapping, so it's instant and stable for every future message from
 * that identity.
 */

const MAX_LID_RESOLUTION_ATTEMPTS = 2;

// Never trust a candidate blindly — must actually look like a real
// phone-number JID, and not just be the original @lid echoed back.
const isValidPhoneJid = (jid, originalLid) => {
  if (!jid || typeof jid !== "string") return false;
  if (!jid.endsWith("@s.whatsapp.net")) return false;
  const userPart = jid.split("@")[0];
  if (!/^\d+$/.test(userPart)) return false;
  if (jid === originalLid) return false;
  return true;
};

// Persist a confirmed mapping — upsert so a later, different mapping
// (rare, but possible if WhatsApp's own internal ID ever rotates)
// simply overwrites the old one rather than needing special handling.
const rememberMapping = async (lidJid, resolvedJid) => {
  try {
    await LidMapping.findOneAndUpdate(
      { lidJid },
      { resolvedJid, lastSeenAt: new Date() },
      { upsert: true }
    );
  } catch (err) {
    logger.warn(`[LID] Could not persist mapping: ${err.message}`);
  }
};

/**
 * resolveSenderJid(msg, sock)
 * Returns:
 *   { resolved: true,  originalJid, resolvedJid, attempts }
 *   { resolved: false, originalJid, resolvedJid: null, attempts, reason }
 */
export const resolveSenderJid = async (msg, sock) => {
  const remoteJid = msg.key.remoteJid;
  const isGroup = remoteJid?.endsWith("@g.us");

  // Group JIDs are never @lid themselves — only a participant inside
  // could be masked, which doesn't block replying to the group. Normal
  // (already-resolved) direct JIDs also skip straight through.
  if (isGroup || !remoteJid?.endsWith("@lid")) {
    return { resolved: true, originalJid: remoteJid, resolvedJid: remoteJid, attempts: 0 };
  }

  const originalJid = remoteJid;
  logger.info(`[LID] Incoming LID sender: ${originalJid}`);

  // ── Attempt 0: our own persistent mapping ─────────────────────────
  try {
    const existing = await LidMapping.findOne({ lidJid: originalJid });
    if (existing && isValidPhoneJid(existing.resolvedJid, originalJid)) {
      logger.info(`[LID] Resolved via own persistent mapping (cache hit)`);
      // Keep lastSeenAt fresh without a full write every time.
      LidMapping.updateOne({ lidJid: originalJid }, { lastSeenAt: new Date() }).catch(() => {});
      return { resolved: true, originalJid, resolvedJid: existing.resolvedJid, attempts: 0 };
    }
  } catch (err) {
    logger.warn(`[LID] Own mapping lookup failed: ${err.message}`);
  }

  let attempts = 0;

  // ── Attempt 1: fields already present on the message event ───────
  attempts++;
  logger.info(`[LID] Resolution attempt ${attempts}`);
  const directCandidate = msg.key.senderPn || msg.key.remoteJidAlt || null;

  if (isValidPhoneJid(directCandidate, originalJid)) {
    logger.info(`[LID] Resolved to ${directCandidate}`);
    await rememberMapping(originalJid, directCandidate);
    return { resolved: true, originalJid, resolvedJid: directCandidate, attempts };
  }
  logger.info(`[LID] Attempt ${attempts} failed`);

  // ── Attempt 2: Baileys' LID→PN mapping cache ──────────────────────
  if (attempts < MAX_LID_RESOLUTION_ATTEMPTS) {
    attempts++;
    logger.info(`[LID] Resolution attempt ${attempts}`);
    try {
      const cached = await sock.signalRepository?.lidMapping?.getPNForLID?.(originalJid);
      if (isValidPhoneJid(cached, originalJid)) {
        logger.info(`[LID] Resolved to ${cached}`);
        await rememberMapping(originalJid, cached);
        return { resolved: true, originalJid, resolvedJid: cached, attempts };
      }
      logger.info(`[LID] Attempt ${attempts} failed`);
    } catch (err) {
      // Distinguish an expected "no mapping" case from a real technical
      // error — either way, don't let this crash message processing.
      logger.warn(`[LID] Attempt ${attempts} error (treated as unresolved): ${err.message}`);
    }
  }

  logger.warn(`[LID] Sender unresolved after ${attempts} attempt(s): ${originalJid}`);
  return { resolved: false, originalJid, resolvedJid: null, attempts, reason: "mapping_not_found" };
};