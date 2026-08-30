import logger from "../utils/logger.js";

let _sock = null;

export const registerSock = (sock) => {
  _sock = sock;
};

export const getSock = () => {
  if (!_sock) throw new Error("Socket not registered");
  return _sock;
};

const random = (min, max) =>
  Math.floor(Math.random() * (max - min + 1)) + min;

const getSmartDelay = (text) => {
  const len = text?.length || 0;

  if (len < 20) return random(1000, 2000);
  if (len < 80) return random(2000, 3500);
  return random(3000, 5000);
};

// Per-jid send queue — keeps messages to the same customer going out in
// order, one at a time.
const queue = new Map();

/**
 * sendMessage
 * -----------
 * Previously this returned nothing, so `await sendMessage(...)` resolved
 * almost instantly — before the real WhatsApp send even happened — and
 * any failure was caught internally and just logged, never reaching the
 * caller. That meant a real send failure looked like success: the job
 * got marked "completed" in BullMQ, no retry fired, and the customer got
 * nothing.
 *
 * Now this actually awaits the real send and re-throws on failure, so
 * processService.js's catch (and BullMQ's retry) work as intended.
 *
 * One thing this has to guard against: the per-jid queue is a promise
 * chain (`prev.then(...)`) — if a chain link rejects and the NEXT
 * message's `.then()` has no rejection handler, the rejection would
 * propagate forever and silently break every future send to that jid.
 * So the chain link itself always resolves; only the value returned to
 * THIS call's caller reflects the real outcome.
 */
export const sendMessage = async (jid, text) => {
  const sock = getSock();

  if (!queue.has(jid)) queue.set(jid, Promise.resolve());
  const prev = queue.get(jid);

  let sendError = null;

  // .catch(() => {}) ensures a previous failure never blocks this or
  // future sends to the same jid — the chain always keeps moving.
  const chainLink = prev.catch(() => {}).then(async () => {
    try {
      await sock.sendPresenceUpdate("composing", jid);

      const delay = getSmartDelay(text);
      await new Promise((res) => setTimeout(res, delay));

      await sock.sendPresenceUpdate("paused", jid);
      await sock.sendMessage(jid, { text });

      logger.info(`Sent to ${jid}`);
    } catch (err) {
      logger.error(err.message);
      sendError = err;
    }
  });

  queue.set(jid, chainLink);
  await chainLink;

  // Surface the failure to the actual caller (processService.js), even
  // though the queue chain itself stayed healthy for future messages.
  if (sendError) throw sendError;
};
