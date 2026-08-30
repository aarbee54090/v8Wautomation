import redis from "../config/redis.js";
import logger from "../utils/logger.js";

const MAX_MESSAGES = 10;
const WINDOW_SEC   = 60;
const CHAR_LIMIT   = 500;

export const isAllowed = async (jid) => {
  const key = `ratelimit:${jid}`;

  // @upstash/redis syntax
  const count = await redis.incr(key);

  // Set expiry only on first message in window
  if (count === 1) {
    await redis.expire(key, WINDOW_SEC);
  }

  if (count > MAX_MESSAGES) {
    logger.warn(`🚫 Rate limit hit for ${jid} (${count}/${MAX_MESSAGES})`);
    return false;
  }

  return true;
};

export const isWithinCharLimit = (text) => {
  if (text.length > CHAR_LIMIT) {
    logger.warn(`🚫 Message too long: ${text.length} chars (limit: ${CHAR_LIMIT})`);
    return false;
  }
  return true;
};