/**
 * providers/cloudflare.js
 * -----------------------
 * Cloudflare Workers AI adapter.
 * Uses REST API directly (not OpenAI compatible).
 * Requires accountId + API token per account.
 */

export const generateText = async ({ secret, accountCfId, model, messages, maxTokens = 300, temperature = 0.7 }) => {
  if (!accountCfId) throw new Error("Cloudflare account ID missing");

  const url = `https://api.cloudflare.com/client/v4/accounts/${accountCfId}/ai/run/${model}`;

  const res = await fetch(url, {
    method:  "POST",
    headers: {
      "Authorization": `Bearer ${secret}`,
      "Content-Type":  "application/json",
    },
    body: JSON.stringify({ messages, max_tokens: maxTokens }),
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    const err = await res.text();
    throw Object.assign(new Error(`Cloudflare error: ${err}`), { status: res.status });
  }

  const data = await res.json();
  const text = data?.result?.response?.trim();
  if (!text) throw new Error("Empty response from Cloudflare");
  return text;
};

export const generateVision = async ({ secret, accountCfId, model, imageBase64, prompt, maxTokens = 512 }) => {
  if (!accountCfId) throw new Error("Cloudflare account ID missing");

  const url = `https://api.cloudflare.com/client/v4/accounts/${accountCfId}/ai/run/${model}`;

  // llava on Workers AI expects raw image bytes as a number array, not a data URL.
  const imageBytes = Array.from(Buffer.from(imageBase64, "base64"));

  const res = await fetch(url, {
    method:  "POST",
    headers: {
      "Authorization": `Bearer ${secret}`,
      "Content-Type":  "application/json",
    },
    body: JSON.stringify({ image: imageBytes, prompt, max_tokens: maxTokens }),
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    const err = await res.text();
    throw Object.assign(new Error(`Cloudflare vision error: ${err}`), { status: res.status });
  }

  const data = await res.json();
  const text = data?.result?.description?.trim() || data?.result?.response?.trim();
  if (!text) throw new Error("Empty vision response from Cloudflare");
  return text;
};

export const getRetryAfterMs = (err) => {
  const h = err?.response?.headers?.["retry-after"];
  return h ? parseInt(h) * 1000 : null;
};