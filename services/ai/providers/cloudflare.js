/**
 * providers/cloudflare.js
 * -----------------------
 * Cloudflare Workers AI adapter.
 * Uses REST API directly (not OpenAI compatible).
 * Requires accountId + API token per account.
 */

// Cloudflare's response shape for data.result.response isn't always a
// plain string for every model — this previously assumed it always
// was and crashed with ".trim is not a function" when it wasn't.
// Handles the common shapes defensively instead of guessing one, and
// fails with a clear, debuggable message (including the actual shape)
// if something genuinely unexpected comes back.
const extractText = (result) => {
  const value = result?.response;

  if (typeof value === "string") return value.trim();

  if (Array.isArray(value)) {
    // Some models return an array of strings or {text/content} chunks
    const joined = value
      .map((item) => (typeof item === "string" ? item : item?.text || item?.content || ""))
      .join("");
    return joined.trim();
  }

  if (value && typeof value === "object") {
    const nested = value.text || value.content || value.message;
    if (typeof nested === "string") return nested.trim();
  }

  // OpenAI-compatible shape — some Cloudflare Workers AI models return
  // this instead of the classic { response: "..." } shape. Confirmed
  // via a real logged error, not a guess: { choices: [{ message: { content } }] }.
  const choiceContent = result?.choices?.[0]?.message?.content;
  if (typeof choiceContent === "string") return choiceContent.trim();

  throw new Error(`Unexpected Cloudflare response shape: ${JSON.stringify(result)?.slice(0, 200)}`);
};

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
  const text = extractText(data?.result);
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
  let text;
  try {
    text = extractText({ response: data?.result?.description || data?.result?.response });
  } catch {
    text = null;
  }
  if (!text) throw new Error("Empty vision response from Cloudflare");
  return text;
};

export const getRetryAfterMs = (err) => {
  const h = err?.response?.headers?.["retry-after"];
  return h ? parseInt(h) * 1000 : null;
};