import OpenAI from "openai";

const client = (secret) => new OpenAI({
  apiKey:  secret,
  baseURL: "https://api.tokenrouter.com/v1",
  timeout: 20000,
});

export const generateText = async ({ secret, model, messages, maxTokens = 300, temperature = 0.7 }) => {
  const res = await client(secret).chat.completions.create({
    model, messages, max_tokens: maxTokens, temperature,
  });
  const text = res.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Empty response from TokenRouter");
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
  if (!text) throw new Error("Empty vision response from TokenRouter");
  return text;
};

export const getRetryAfterMs = (err) => {
  const h = err?.response?.headers?.["retry-after"];
  return h ? parseInt(h) * 1000 : null;
};
