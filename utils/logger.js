
  
/**
 * logger.js
 * Structured logger with request tracking:
 * user ID, message preview, response preview, model, status, latency
 *
 * Also keeps an in-memory ring buffer of the last LOG_BUFFER_SIZE lines
 * so the frontend can display backend logs (which model answered, which
 * key failed, etc.) via GET /api/system/logs — no external log service
 * needed. Poll that endpoint to refresh; not live-streamed over socket
 * (an earlier version did that and caused an infinite emit→log→emit
 * recursion loop — removed).
 */

const fmt = () => new Date().toISOString();

const LOG_BUFFER_SIZE = 300;
const logBuffer = [];

const pushToBuffer = (level, message) => {
  logBuffer.push({ level, message, timestamp: new Date().toISOString() });
  if (logBuffer.length > LOG_BUFFER_SIZE) logBuffer.shift();
};

export const getLogBuffer = () => logBuffer;

const logger = {
  info: (msg, ...args) => {
    console.log(`[INFO]  ${fmt()} — ${msg}`, ...args);
    pushToBuffer("info", [msg, ...args].join(" "));
  },

  error: (msg, ...args) => {
    console.error(`[ERROR] ${fmt()} — ${msg}`, ...args);
    pushToBuffer("error", [msg, ...args].join(" "));
  },

  warn: (msg, ...args) => {
    console.warn(`[WARN]  ${fmt()} — ${msg}`, ...args);
    pushToBuffer("warn", [msg, ...args].join(" "));
  },

  debug: (msg, ...args) => {
    if (process.env.DEBUG === "true") {
      console.log(`[DEBUG] ${fmt()} — ${msg}`, ...args);
      pushToBuffer("debug", [msg, ...args].join(" "));
    }
  },

  /**
   * Log a full AI request cycle.
   * @param {{ jid, message, reply, model, status, latencyMs }} fields
   */
  request: ({ jid, message, reply, model, status, latencyMs }) => {
    const shortJid = jid.split("@")[0];
    const msgPreview = message.slice(0, 60).replace(/\n/g, " ");
    const replyPreview = (reply || "").slice(0, 80).replace(/\n/g, " ");
    console.log(
      `[REQ]   ${fmt()} | user=${shortJid} | status=${status} | model=${model} | ${latencyMs}ms\n` +
        `        MSG: "${msgPreview}"\n` +
        `        RPL: "${replyPreview}"`
    );
    pushToBuffer("request", `user=${shortJid} | status=${status} | model=${model} | ${latencyMs}ms | "${msgPreview}"`);
  },
};

export default logger;