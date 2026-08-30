import redis from "../config/redis.js";
import logger from "../utils/logger.js";

/**
 * dedupService.js
 * ---------------
 * Prevents processing the same message twice within 30 seconds.
 * Uses @upstash/redis REST client syntax.
 *
 * Keyed on messageId ALONE — deliberately not on jid. WhatsApp message
 * IDs are already unique, and including the jid caused a real bug with
 * @lid (privacy-masked) senders: whether a given @lid resolves to a
 * real phone number is flaky between redeliveries of the SAME message,
 * so the key changed each time resolution flipped (phone JID vs raw
 * @lid), letting the identical message slip past dedup and get
 * processed repeatedly with inconsistent outcomes.
 */

const DEDUP_WINDOW_SEC = 30;

export const isDuplicate = async (jid, messageId) => {
  const key = `dedup:${messageId}`;

  // @upstash/redis syntax — different from ioredis!
  // nx: only set if not exists, ex: expire in seconds
  const result = await redis.set(key, "1", { nx: true, ex: DEDUP_WINDOW_SEC });

  // result = "OK" → newly set → not duplicate
  // result = null → already exists → duplicate
  const duplicate = result === null;

  if (duplicate) {
    logger.warn(`⚠️ Duplicate message skipped: ${messageId} from ${jid}`);
  }

  return duplicate;
};