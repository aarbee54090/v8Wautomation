/**
 * errorClassifier.js
 * ------------------
 * Classifies any provider error into a common type.
 */

export const ERROR_TYPES = {
  RATE_LIMITED:   "RATE_LIMITED",
  AUTH_ERROR:     "AUTH_ERROR",
  INVALID_KEY:    "INVALID_KEY",
  BAD_REQUEST:    "BAD_REQUEST",
  TIMEOUT:        "TIMEOUT",
  SERVER_ERROR:   "SERVER_ERROR",
  NETWORK_ERROR:  "NETWORK_ERROR",
  CONTENT_POLICY: "CONTENT_POLICY",
  UNKNOWN:        "UNKNOWN",
};

export const classifyError = (err) => {
  const message = (err?.message || "").toLowerCase();
  const status  = err?.status || err?.response?.status || extractStatus(message);

  if (status === 429 || message.includes("429") || message.includes("rate limit") ||
      message.includes("too many requests") || message.includes("quota exceeded")) {
    return ERROR_TYPES.RATE_LIMITED;
  }

  if (status === 401 || message.includes("401") || message.includes("unauthorized") ||
      message.includes("invalid api key") || message.includes("authentication")) {
    return ERROR_TYPES.AUTH_ERROR;
  }

  if (status === 403 || message.includes("403") || message.includes("user not found") ||
      message.includes("invalid_api_key") || message.includes("insufficient credits") ||
      message.includes("402") || message.includes("forbidden")) {
    return ERROR_TYPES.INVALID_KEY;
  }

  if (status === 400 || message.includes("400") || message.includes("bad request")) {
    return ERROR_TYPES.BAD_REQUEST;
  }

  if (message.includes("content policy") || message.includes("content filter") ||
      message.includes("safety") || message.includes("moderation")) {
    return ERROR_TYPES.CONTENT_POLICY;
  }

  if (status >= 500 || message.includes("500") || message.includes("503") ||
      message.includes("server error") || message.includes("service unavailable")) {
    return ERROR_TYPES.SERVER_ERROR;
  }

  if (message.includes("timeout") || message.includes("timed out") ||
      message.includes("econnreset") || message.includes("socket hang up")) {
    return ERROR_TYPES.TIMEOUT;
  }

  if (message.includes("econnrefused") || message.includes("network") ||
      message.includes("fetch failed") || message.includes("enotfound")) {
    return ERROR_TYPES.NETWORK_ERROR;
  }

  return ERROR_TYPES.UNKNOWN;
};

export const shouldRotateKey    = (t) => ["RATE_LIMITED", "AUTH_ERROR", "INVALID_KEY", "SERVER_ERROR"].includes(t);
export const shouldMarkInvalid  = (t) => ["AUTH_ERROR", "INVALID_KEY"].includes(t);
export const shouldCooldown     = (t) => ["RATE_LIMITED", "SERVER_ERROR", "TIMEOUT", "NETWORK_ERROR"].includes(t);
export const shouldNotRotate    = (t) => ["BAD_REQUEST", "CONTENT_POLICY"].includes(t);

const extractStatus = (message) => {
  const match = message.match(/\b(4\d{2}|5\d{2})\b/);
  return match ? parseInt(match[1]) : null;
};
