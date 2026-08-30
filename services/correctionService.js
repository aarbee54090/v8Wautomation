import Correction from "../models/Correction.js";
import OpenAI from "openai";
import logger from "../utils/logger.js";

const client = new OpenAI({
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: process.env.OPENROUTER_API_KEY,
});

/**
 * correctionService.js
 * ---------------------
 * Uses OpenRouter text-embedding-3-small for semantic similarity.
 * Very cheap — $0.02 per 1M tokens (corrections are tiny texts).
 */

// ── Generate embedding using OpenRouter ───────────────────────────────
const getEmbedding = async (text) => {
  const res = await client.embeddings.create({
    model: "openai/text-embedding-3-small",
    input: text,
  });
  return res.data[0].embedding;
};

// ── Cosine similarity between two vectors ─────────────────────────────
const cosineSimilarity = (a, b) => {
  const dot    = a.reduce((sum, val, i) => sum + val * b[i], 0);
  const magA   = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
  const magB   = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0));
  return dot / (magA * magB);
};

// ── Save a new correction ─────────────────────────────────────────────
export const saveCorrection = async ({ customerMessage, badReply, correction, tag }) => {
  try {
    // Generate embedding for semantic search later
    const embedding = await getEmbedding(customerMessage);

    const saved = await Correction.create({
      customerMessage,
      badReply,
      correction,
      embedding,
      tag: tag || "other",
    });

    logger.info(`✅ Correction saved: "${customerMessage.slice(0, 40)}..."`);
    return saved;
  } catch (err) {
    logger.error("saveCorrection error:", err.message);
    throw err;
  }
};

// ── Find similar corrections for a new message ────────────────────────
export const findSimilarCorrections = async (message, topK = 3, threshold = 0.75) => {
  try {
    // 1. Get all corrections from DB
    const all = await Correction.find({ embedding: { $exists: true, $not: { $size: 0 } } });
    if (all.length === 0) return [];

    // 2. Generate embedding for incoming message
    const msgEmbedding = await getEmbedding(message);

    // 3. Calculate similarity for each correction
    const scored = all.map((doc) => ({
      doc,
      score: cosineSimilarity(msgEmbedding, doc.embedding),
    }));

    // 4. Filter by threshold and sort by similarity
    const relevant = scored
      .filter((item) => item.score >= threshold)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    // 5. Increment usage count for matched corrections
    if (relevant.length > 0) {
      const ids = relevant.map((r) => r.doc._id);
      await Correction.updateMany({ _id: { $in: ids } }, { $inc: { usageCount: 1 } });
      logger.info(`🎯 Found ${relevant.length} similar correction(s) for: "${message.slice(0, 40)}"`);
    }

    return relevant.map((r) => ({
      customerMessage: r.doc.customerMessage,
      badReply:        r.doc.badReply,
      correction:      r.doc.correction,
      feedback:        r.doc.feedback || null,
      similarity:      r.score.toFixed(2),
    }));

  } catch (err) {
    logger.error("findSimilarCorrections error:", err.message);
    return []; // safe fallback — don't crash if correction lookup fails
  }
};