import OpenAI from "openai";

const client = (secret) => new OpenAI({
  baseURL: "https://openrouter.ai/api/v1",
  apiKey:  secret,
  defaultHeaders: {
    "HTTP-Referer": process.env.APP_URL || "http://localhost:5000",
    "X-Title":      "whatsapp-bot",
  },
  timeout: 20000,
});

export const generateText = async ({ secret, model, messages, maxTokens = 300, temperature = 0.7 }) => {
  const res = await client(secret).chat.completions.create({
    model, messages, max_tokens: maxTokens, temperature,
  });
  const text = res.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Empty response from OpenRouter");
  return text;
};

export const generateVision = async ({ secret, model, imageBase64, mimeType, prompt, extraBlocks = [], maxTokens = 600 }) => {
  const content = [
    ...extraBlocks,
    { type: "image_url", image_url: { url: `data:${mimeType};base64,${imageBase64}`, detail: "high" } },
    { type: "text", text: prompt },
  ];
  const res = await client(secret).chat.completions.create({
    model, messages: [{ role: "user", content }], max_tokens: maxTokens,
  });
  const text = res.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Empty vision response from OpenRouter");
  return text;
};

export const getRetryAfterMs = (err) => {
  const h = err?.response?.headers?.["retry-after"] || err?.headers?.["retry-after"];
  return h ? parseInt(h) * 1000 : null;
};
