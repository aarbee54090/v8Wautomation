/**
 * aiRouter.js
 * -----------
 * Routes text/vision requests through all providers.
 * Flow per request:
 *   1. Get providers for type (text|vision) in priority order
 *   2. For each provider → get best available key (health score)
 *   3. Try models in order for that provider
 *   4. On success → record success → return
 *   5. On failure → classify error → record failure → try next provider
 */

import { getAvailableKey, recordSuccess, recordFailure } from "./keyManager.js";
import { getProvider }                                    from "./providers/index.js";
import { getProvidersByType }                             from "./providerConfig.js";
import { shouldNotRotate }                                from "./errorClassifier.js";
import logger                                             from "../../utils/logger.js";

// Some models (e.g. Groq's qwen3, DeepSeek-R1-distill, and other
// "reasoning" models) can emit their internal chain-of-thought wrapped
// in <think>...</think> tags inline in the content, instead of keeping
// it out of the final answer. Strip it centrally here so it can never
// leak into a customer-facing message or break JSON parsing, regardless
// of which provider/model produced it.
const stripThinkTags = (text) => {
  if (typeof text !== "string") return text;

  // Remove any fully-closed <think>...</think> blocks
  let cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  // If an unclosed <think> tag remains (response got cut off mid-reasoning),
  // everything from that point on is guaranteed noise — drop it.
  const openIdx = cleaned.toLowerCase().indexOf("<think>");
  if (openIdx !== -1) {
    cleaned = cleaned.slice(0, openIdx).trim();
  }

  return cleaned;
};

// ── Try one provider with one key, cycling through its models ─────────
const tryProvider = async (providerConfig, key, type, payload) => {
  const adapter = getProvider(providerConfig.provider);
  const fn      = type === "vision" ? adapter.generateVision : adapter.generateText;

  for (const model of key.models) {
    try {
      logger.info(`🔑 ${providerConfig.provider} | key:${key.id} | model:${model}`);

      const result = await fn({
        secret:      key.secret,
        accountCfId: key.accountCfId, // only used by Cloudflare
        model,
        ...payload,
      });

      const cleanedResult = stripThinkTags(result);
      if (typeof result === "string" && !cleanedResult) {
        // Entire response was reasoning content with no real answer left —
        // treat as a failure so the router rotates to the next model/key.
        throw new Error("Response was only reasoning content, no answer");
      }

      recordSuccess(key.id);
      logger.info(`✅ ${providerConfig.provider}/${model}`);
      return { success: true, result: cleanedResult };

    } catch (err) {
      const retryAfterMs = adapter.getRetryAfterMs?.(err) || null;
      const errorType    = recordFailure(key.id, err, retryAfterMs);

      logger.warn(`⚠️ ${providerConfig.provider}/${model} failed: ${err.message}`);

      // BAD_REQUEST / CONTENT_POLICY — no point trying other models
      if (shouldNotRotate(errorType)) {
        return { success: false, shouldSkipProvider: true };
      }

      // Key-level error — stop trying models, let router move to next provider
      if (["AUTH_ERROR", "INVALID_KEY", "RATE_LIMITED"].includes(errorType)) {
        return { success: false, shouldSkipProvider: false };
      }

      // Model-level error — try next model
      continue;
    }
  }

  return { success: false };
};

// ── Route through all providers ───────────────────────────────────────
const route = async (type, payload) => {
  const providerConfigs = getProvidersByType(type);

  for (const config of providerConfigs) {
    const key = getAvailableKey(config.provider, type);

    if (!key) {
      logger.warn(`⚠️ No healthy keys for ${config.provider}/${type} — skipping`);
      continue;
    }

    const { success, result, shouldSkipProvider } = await tryProvider(config, key, type, payload);

    if (success) return result;
    if (shouldSkipProvider) continue;

    // Try to get another key from same provider before moving on
    const key2 = getAvailableKey(config.provider, type);
    if (key2 && key2.id !== key.id) {
      const retry = await tryProvider(config, key2, type, payload);
      if (retry.success) return retry.result;
    }

    logger.warn(`⚠️ ${config.provider}/${type} exhausted — trying next provider`);
  }

  return null;
};

// ── Public API ────────────────────────────────────────────────────────
export const generateText = (messages, maxTokens = 300, temperature = 0.7) =>
  route("text", { messages, maxTokens, temperature });

export const generateVision = (imageBase64, mimeType, prompt, extraBlocks = [], maxTokens = 600) =>
  route("vision", { imageBase64, mimeType, prompt, extraBlocks, maxTokens });
