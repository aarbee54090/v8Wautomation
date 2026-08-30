import { generateReply } from "./ai/aiService.js";
import { getHistory } from "./memoryService.js";
import { sendMessage } from "./whatsappService.js";
import { detectIntent } from "./ai/intentService.js";
import { sendMediaForIntent } from "./mediaService.js";
import {
  extractImageDetails,
  matchProduct,
  interpretCustomizationReply,
  mergeExtractionWithChanges,
  buildAcknowledgmentContext,
  buildMatchReplyContext,
  buildNonProductContext,
  isNonProductImage,
} from "./ruleEngine.js";
import ImageMessage from "../models/ImageMessage.js";
import {
  getState,
  updateStage,
  setInterestedProduct,
  updateCollectedInfo,
  setPendingImageAnalysis,
  clearPendingImageAnalysis,
} from "./stateService.js";
import logger from "../utils/logger.js";

/**
 * processService.js — The Brain
 * ─────────────────────────────
 * `chunks` is a mix of buffered text/image pieces collected over the
 * 15-20s window. Three cases, checked in order:
 *
 *   CASE A — new image(s) arrived this turn (always takes priority,
 *     even mid-customization-flow, per "just handle whatever they
 *     actually said"). Extracts details; if accompanying text already
 *     answers "any changes?" upfront, matches immediately in the same
 *     turn — otherwise acknowledges + asks the question and ends the
 *     turn (AWAITING_CUSTOMIZATION), no price yet.
 *
 *   CASE B — text-only, and we're waiting on a customization answer.
 *     Interprets the reply; if it's confidently answering, merges any
 *     stated changes and matches. If expired (>30min) or the customer
 *     said something unrelated, clears pending state and falls through
 *     to case C — no forced "please answer my question first".
 *
 *   CASE C — the normal text-only intent-detection flow, unchanged.
 */

const PENDING_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes

const getStoredImage = async (imageId) => {
  const img = await ImageMessage.findById(imageId).select("imageBase64 mimeType");
  if (!img) return null;
  return { base64: img.imageBase64, mimeType: img.mimeType };
};

const trackMatchedProduct = async (jid, results, fallbackReason) => {
  const topMatch = results.find((r) => r?.product)?.product;
  if (topMatch) {
    await setInterestedProduct(jid, topMatch.name);
    await updateStage(jid, "COLLECTING_INFO", `product matched: ${topMatch.name}`);
  } else {
    await updateStage(jid, "COLLECTING_INFO", fallbackReason);
  }
  return topMatch;
};

// Marks the job as "already replied" right after a confirmed send, so
// if something LATER in the same run throws and BullMQ retries, the
// retry sees this flag and skips straight past reprocessing instead of
// generating and sending a second reply.
const markReplySent = async (job) => {
  if (!job) return;
  try {
    await job.updateData({ ...job.data, replySent: true });
  } catch (err) {
    logger.warn(`⚠️ Could not mark job ${job.id} as replySent: ${err.message}`);
  }
};

export const processBufferedMessages = async (jid, chunks, job = null) => {
  const textParts = chunks.filter((c) => c.type === "text").map((c) => c.text);
  const imageChunks = chunks.filter((c) => c.type === "image");
  const combinedText = textParts.join("\n\n");

  logger.info(`🧠 Processing | jid=${jid} | text=${textParts.length} | images=${imageChunks.length}`);

  try {
    const state = await getState(jid);
    // Checked BEFORE any reply is generated/saved this turn — reflects
    // whether the customer has ever actually gotten a reply before, so
    // greeting-only prompt sections (category: "greeting") only apply once.
    const priorHistory = await getHistory(jid);
    const isFirstMsg = priorHistory.length === 0;
    let finalReply = null;

    // ══════════════════════════════════════════════════════════════
    // CASE A — new image(s) this turn — always takes priority
    // ══════════════════════════════════════════════════════════════
    if (imageChunks.length > 0) {
      const extracted = [];
      for (const img of imageChunks) {
        const extraction = await extractImageDetails(img.base64, img.mimeType, img.caption);
        logger.info(`🔍 Image details: kind=${extraction.imageKind} | category=${extraction.category} | print=${extraction.printType}`);
        extracted.push({ imageId: img.imageId, base64: img.base64, mimeType: img.mimeType, caption: img.caption, extraction });
      }

      const productItems = extracted.filter((e) => !isNonProductImage(e.extraction));
      const nonProductItems = extracted.filter((e) => isNonProductImage(e.extraction));

      const contextBlocks = [];
      let matchResults = [];

      if (productItems.length > 0) {
        // If accompanying text arrived in the SAME batch, check whether it
        // already answers "any changes?" upfront — skips the extra turn.
        let interpretResult = null;
        if (combinedText.trim()) {
          interpretResult = await interpretCustomizationReply(
            combinedText,
            productItems.map((e) => e.extraction)
          );
        }

        if (interpretResult?.isAnsweringCustomization) {
          // ── Answered upfront — match immediately, same turn ──────────
          for (const item of productItems) {
            const merged = mergeExtractionWithChanges(item.extraction, interpretResult.changes);
            const matched = await matchProduct(item.base64, item.mimeType, item.caption, merged);
            matchResults.push({ ...matched, changesApplied: interpretResult.changes, imageId: item.imageId });
          }
          contextBlocks.push(await buildMatchReplyContext(matchResults));
          if (interpretResult.quantity) {
            await updateCollectedInfo(jid, { quantity: interpretResult.quantity });
          }
          await clearPendingImageAnalysis(jid);
          await trackMatchedProduct(jid, matchResults, "customization answered upfront, no products yet");
        } else {
          // ── Turn 1 — acknowledge + ask, no price yet ──────────────────
          contextBlocks.push(
            buildAcknowledgmentContext(
              productItems.map((e) => e.extraction),
              productItems.map((e) => e.caption).filter(Boolean).join("; ")
            )
          );
          await setPendingImageAnalysis(
            jid,
            productItems.map((e) => ({ imageId: e.imageId, extraction: e.extraction }))
          );
          await updateStage(jid, "AWAITING_CUSTOMIZATION", "asked about customization");
        }
      }

      for (const item of nonProductItems) {
        contextBlocks.push(buildNonProductContext(item.extraction, item.caption, state.interestedProduct));
      }

      const combinedContext = [...textParts, ...contextBlocks].filter(Boolean).join("\n\n");
      finalReply = await generateReply(jid, combinedContext, isFirstMsg);
      await sendMessage(jid, finalReply);
      await markReplySent(job);

      // Persist per-image records
      const resultByImageId = new Map(matchResults.map((r) => [String(r.imageId), r]));
      for (const item of extracted) {
        const match = resultByImageId.get(String(item.imageId));
        await ImageMessage.findByIdAndUpdate(item.imageId, {
          "analysis.type": item.extraction.imageKind,
          "analysis.description": item.extraction.description,
          "analysis.confidence": match?.confidence ?? 0,
          appliedRule: match?.product?.category ?? null,
          botReply: finalReply,
        });
      }

      return;
    }

    // ══════════════════════════════════════════════════════════════
    // CASE B — text-only, waiting on a customization answer
    // ══════════════════════════════════════════════════════════════
    if (state.stage === "AWAITING_CUSTOMIZATION" && state.pendingImageAnalysis?.length) {
      const isExpired =
        !state.pendingImageAnalysisAt ||
        Date.now() - new Date(state.pendingImageAnalysisAt).getTime() > PENDING_EXPIRY_MS;

      if (!isExpired && combinedText.trim()) {
        const interpretResult = await interpretCustomizationReply(
          combinedText,
          state.pendingImageAnalysis.map((p) => p.extraction)
        );

        if (interpretResult.isAnsweringCustomization) {
          const matchResults = [];
          for (const pending of state.pendingImageAnalysis) {
            const stored = await getStoredImage(pending.imageId);
            if (!stored) continue;
            const merged = mergeExtractionWithChanges(pending.extraction, interpretResult.changes);
            const matched = await matchProduct(stored.base64, stored.mimeType, null, merged);
            matchResults.push({ ...matched, changesApplied: interpretResult.changes, imageId: pending.imageId });
          }

          await clearPendingImageAnalysis(jid);
          await trackMatchedProduct(jid, matchResults, "customization answered, no products yet");

          const context = await buildMatchReplyContext(matchResults);
          if (interpretResult.quantity) {
            await updateCollectedInfo(jid, { quantity: interpretResult.quantity });
          }
          finalReply = await generateReply(jid, context, isFirstMsg);
          await sendMessage(jid, finalReply);
          await markReplySent(job);

          const resultByImageId = new Map(matchResults.map((r) => [String(r.imageId), r]));
          for (const pending of state.pendingImageAnalysis) {
            const match = resultByImageId.get(String(pending.imageId));
            await ImageMessage.findByIdAndUpdate(pending.imageId, {
              "analysis.confidence": match?.confidence ?? 0,
              appliedRule: match?.product?.category ?? null,
              botReply: finalReply,
            });
          }

          return;
        }
      }

      // Expired, or not actually answering — clear pending, fall through
      // to normal handling below (no forced re-prompt).
      await clearPendingImageAnalysis(jid);
      await updateStage(jid, "NEW", isExpired ? "customization question expired" : "customer said something unrelated");
    }

    // ══════════════════════════════════════════════════════════════
    // CASE C — normal text-only flow
    // ══════════════════════════════════════════════════════════════
    if (!combinedText.trim()) {
      logger.warn(`[ProcessService] Nothing to process for ${jid}`);
      return;
    }

    const [intentData, freshState] = await Promise.all([
      detectIntent(combinedText),
      getState(jid),
    ]);

    const { intent, product, needs_media, media_category, extracted: extractedInfo } = intentData;
    logger.info(`📊 Stage: ${freshState.stage} | Intent: ${intent} | Product: ${product}`);

    if (product) {
      await setInterestedProduct(jid, product);
    }

    if (intent === "browse_product") {
      if (freshState.stage === "NEW" || freshState.stage === "INTERESTED") {
        await updateStage(jid, "COLLECTING_INFO", `customer mentioned ${product}`);
      }
    }

    if (intent === "give_info") {
      const infoToSave = {};
      if (extractedInfo?.quantity) infoToSave.quantity = extractedInfo.quantity;
      if (extractedInfo?.quality) infoToSave.quality = extractedInfo.quality;
      if (extractedInfo?.color) infoToSave.color = extractedInfo.color;
      if (extractedInfo?.size) infoToSave.size = extractedInfo.size;
      if (Object.keys(infoToSave).length > 0) {
        await updateCollectedInfo(jid, infoToSave);
      }
    }

    if (intent === "request_design") {
      await updateStage(jid, "READY_FOR_DESIGN", "customer asked for designs");
    }

    if (intent === "payment") {
      await updateStage(jid, "ORDERING", "customer wants to pay");
    }

    // Pricing is prompt-only now — no DB calculation, single source of
    // truth is whatever's written in Prompt Manager's pricing sections.

    // Give the AI what's ALREADY been collected — without this it only
    // sees the raw message text (e.g. just "15 ota") with no idea a
    // quantity question was pending, so it re-asks questions the
    // customer already answered.
    const latestState = await getState(jid);
    const known = latestState.collectedInfo || {};
    const knownLines = [
      latestState.interestedProduct ? `Product: ${latestState.interestedProduct}` : null,
      known.quantity ? `Quantity: ${known.quantity}` : null,
      known.quality ? `Quality: ${known.quality}` : null,
      known.color ? `Color: ${known.color}` : null,
      known.size ? `Size: ${known.size}` : null,
    ].filter(Boolean);

    const stateContext = knownLines.length
      ? `\n\n[ALREADY KNOWN — do NOT ask about any of these again]\n${knownLines.join("\n")}\nCurrent stage: ${latestState.stage}`
      : "";

    if (!needs_media || !media_category) {
      finalReply = await generateReply(jid, combinedText + stateContext, isFirstMsg);
      await sendMessage(jid, finalReply);
      await markReplySent(job);
    } else {
      logger.info(`📤 Sending media for category: ${media_category}`);
      await sendMediaForIntent(jid, media_category);
      await markReplySent(job);
    }

  } catch (err) {
    logger.error(`[ProcessService] Error for ${jid}:`, err);
    // Re-throw so BullMQ retries this job (attempts:3, exponential backoff
    // per queueService.js) instead of silently dropping the user's reply.
    throw err;
  }
};