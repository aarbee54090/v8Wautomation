import OpenAI from "openai";

const client = (secret) => new OpenAI({
  apiKey:  secret,
  baseURL: "https://integrate.api.nvidia.com/v1",
  timeout: 20000, // fail fast → rotate to next key/provider instead of hanging
});

const streamToText = async (stream) => {
  let text = "";
  for await (const chunk of stream) {
    // skip reasoning_content to avoid thinking leak
    text += chunk.choices[0]?.delta?.content || "";
  }
  return text.trim();
};

// Nemotron models are reasoning models — without this flag they stream
// internal "thinking" tokens into content, producing garbled output and
// much higher latency.
const NO_THINKING = { chat_template_kwargs: { thinking: false } };

export const generateText = async ({ secret, model, messages, maxTokens = 300, temperature = 0.7 }) => {
  const stream = await client(secret).chat.completions.create({
    model, messages, max_tokens: maxTokens, temperature, top_p: 0.95, stream: true,
    ...NO_THINKING,
  });
  const text = await streamToText(stream);
  if (!text) throw new Error("Empty response from NVIDIA");
  return text;
};

export const generateVision = async ({ secret, model, imageBase64, mimeType, prompt, extraBlocks = [], maxTokens = 600 }) => {
  const content = [
    ...extraBlocks,
    { type: "image_url", image_url: { url: `data:${mimeType};base64,${imageBase64}`, detail: "high" } },
    { type: "text", text: prompt },
  ];
  const stream = await client(secret).chat.completions.create({
    model, messages: [{ role: "user", content }], max_tokens: maxTokens, stream: true,
    ...NO_THINKING,
  });
  const text = await streamToText(stream);
  if (!text) throw new Error("Empty vision response from NVIDIA");
  return text;
};

export const getRetryAfterMs = (err) => {
  const h = err?.response?.headers?.["retry-after"];
  return h ? parseInt(h) * 1000 : null;
};