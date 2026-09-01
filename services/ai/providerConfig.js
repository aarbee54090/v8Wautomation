/**
 * providerConfig.js
 * -----------------
 * Single source of truth for all providers, models, and keys.
 */

const envKeys = (prefix, count) =>
  Array.from({ length: count }, (_, i) => ({
    id:  `${prefix}-${i + 1}`,
    env: `${prefix.toUpperCase().replace(/-/g, "_")}_${i + 1}`,
  })).filter((k) => process.env[k.env]);

export const PROVIDER_CONFIG = [

  // ── GROQ — text only, 30 req/min per account ──────────────────────
  {
    provider: "groq",
    type:     "text",
    models: [
      "openai/gpt-oss-20b",
      "openai/gpt-oss-120b",
      "qwen/qwen3.6-27b",
    ],
    accounts: envKeys("groq-api-key", 13).map((k) => ({
      id:   `groq-acc-${k.id.split("-").pop()}`,
      keys: [k],
    })),
    limits: { requestsPerMinute: 30, cooldownMs: 61000 },
  },

  // ── OPENROUTER — text ─────────────────────────────────────────────
  {
    provider: "openrouter",
    type:     "text",
    models: [
      // "openai/gpt-oss-20b:free" was 404ing, and dropping ":free" (my
      // earlier fix) was WRONG — that's not a renamed free tier, it's
      // a genuinely paid-only model now, which just failed differently
      // (402 insufficient credits) instead of 404. Removed outright —
      // no free variant of this one currently exists.
      // "nvidia/nemotron-nano-9b-v2:free" also doesn't exist anymore
      // (404, no endpoints) — removed, no direct replacement found.
      "google/gemma-4-26b-a4b-it:free",
      "google/gemma-4-31b-it:free",
      "nvidia/nemotron-3-super-120b-a12b:free",
      "nvidia/nemotron-3.5-lightning:free",
      "poolside/laguna-s-2.1:free",
      "poolside/laguna-xs-2.1:free",
      "nvidia/nemotron-3-nano-30b-a3b:free",
      "dots-studio/dots-3-note-preview:free",
      "nvidia/nemotron-3-ultra-550b-a55b:free",
      "z-ai/glm-5.2:free",
      "cohere/north-mini-code:free",
      "inclusionai/ling-3.0-flash-fin:free",
      "thinkingmachines/inkling-small:free",
      "minimax/minimax-m3:free",
    ],
    accounts: envKeys("openrouter-api-key", 14).map((k) => ({
      id:   `openrouter-acc-${k.id.split("-").pop()}`,
      keys: [k],
    })),
    limits: { requestsPerMinute: 20, cooldownMs: 61000 },
  },

  // ── OPENROUTER — vision ───────────────────────────────────────────
  {
    provider: "openrouter",
    type:     "vision",
    models: ["openai/gpt-4o-mini"],
    accounts: envKeys("openrouter-api-key", 14).map((k) => ({
      id:   `openrouter-vision-acc-${k.id.split("-").pop()}`,
      keys: [{ ...k, id: `openrouter-vision-key-${k.id.split("-").pop()}` }],
    })),
    limits: { requestsPerMinute: 20, cooldownMs: 61000 },
  },

  // ── NVIDIA — text ─────────────────────────────────────────────────
  {
    provider: "nvidia",
    type:     "text",
    models: [
      "meta/llama-3.1-8b-instruct",
      "microsoft/phi-3-mini-128k-instruct",
    ],
    accounts: envKeys("nvidia-api-key", 11).map((k) => ({
      id:   `nvidia-acc-${k.id.split("-").pop()}`,
      keys: [k],
    })),
    limits: { requestsPerMinute: 40, cooldownMs: 61000 },
  },

  // ── NVIDIA — vision ───────────────────────────────────────────────
  {
    provider: "nvidia",
    type:     "vision",
    models: [
      "nvidia/nemotron-nano-12b-v2-vl",
      "meta/llama-3.2-90b-vision-instruct",
      "meta/llama-3.2-11b-vision-instruct",
    ],
    accounts: envKeys("nvidia-api-key", 11).map((k) => ({
      id:   `nvidia-vision-acc-${k.id.split("-").pop()}`,
      keys: [{ ...k, id: `nvidia-vision-key-${k.id.split("-").pop()}` }],
    })),
    limits: { requestsPerMinute: 40, cooldownMs: 61000 },
  },

  // ── CLOUDFLARE — text ─────────────────────────────────────────────
  {
    provider: "cloudflare",
    type:     "text",
    models: [
      "@cf/meta/llama-3.1-8b-instruct",
      "@cf/mistral/mistral-7b-instruct-v0.1",
    ],
    accounts: [1, 2, 3].map((i) => ({
      id:        `cloudflare-acc-${i}`,
      accountId: process.env[`CLOUDFLARE_ACCOUNT_ID_${i}`],
      keys:      process.env[`CLOUDFLARE_API_KEY_${i}`]
        ? [{ id: `cloudflare-key-${i}`, env: `CLOUDFLARE_API_KEY_${i}` }]
        : [],
    })).filter((acc) => acc.keys.length > 0 && acc.accountId),
    limits: { requestsPerMinute: 100, cooldownMs: 61000 },
  },

  // ── CLOUDFLARE — vision ───────────────────────────────────────────
  {
    provider: "cloudflare",
    type:     "vision",
    models: ["@cf/llava-hf/llava-1.5-7b-hf"],
    accounts: [1, 2, 3].map((i) => ({
      id:        `cloudflare-vision-acc-${i}`,
      accountId: process.env[`CLOUDFLARE_ACCOUNT_ID_${i}`],
      keys:      process.env[`CLOUDFLARE_API_KEY_${i}`]
        ? [{ id: `cloudflare-vision-key-${i}`, env: `CLOUDFLARE_API_KEY_${i}` }]
        : [],
    })).filter((acc) => acc.keys.length > 0 && acc.accountId),
    limits: { requestsPerMinute: 100, cooldownMs: 61000 },
  },

  // ── TOKENROUTER — text ────────────────────────────────────────────
  {
    provider: "tokenrouter",
    type:     "text",
    models: ["deepseek/deepseek-v4-pro-0813-free",
"qwen/qwen3.8-max-free",
"nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"],
    accounts: envKeys("tokenrouter-api-key", 5).map((k) => ({
      id:   `tokenrouter-acc-${k.id.split("-").pop()}`,
      keys: [k],
    })),
    limits: { requestsPerMinute: 50, cooldownMs: 61000 },
  },

];

// Priority order for routing
export const getProvidersByType = (type) => {
  const priority = {
    text:   ["groq", "openrouter", "nvidia", "cloudflare", "tokenrouter"],
    vision: ["nvidia", "cloudflare"],
  };

  const order   = priority[type] || [];
  const configs = PROVIDER_CONFIG.filter((p) => p.type === type && p.accounts.length > 0);

  return configs.sort((a, b) => {
    const ai = order.indexOf(a.provider);
    const bi = order.indexOf(b.provider);
    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
  });
};

export const getKeySecret = (keyEnv) => process.env[keyEnv] || null;