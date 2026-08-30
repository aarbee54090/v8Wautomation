import Groq from "groq-sdk";

export const generateText = async ({ secret, model, messages, maxTokens = 300, temperature = 0.7 }) => {
  const client = new Groq({ apiKey: secret, timeout: 20000 });
  const res = await client.chat.completions.create({
    model, messages, max_tokens: maxTokens, temperature,
  });
  const text = res.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Empty response from Groq");
  return text;
};

export const generateVision = async () => {
  throw new Error("Groq does not support vision");
};

export const getRetryAfterMs = (err) => {
  const h = err?.response?.headers?.["retry-after"] ||
            err?.headers?.["x-ratelimit-reset-requests"];
  return h ? parseInt(h) * 1000 : null;
};
