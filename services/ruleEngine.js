import Product from "../models/Product.js";
import logger from "../utils/logger.js";
import { generateText } from "./ai/aiRouter.js";
import { generateVisionReply } from "./ai/aiService.js";
import { buildPrompt } from "../prompt/systemPrompt.js";

/**
 * ruleEngine.js
 * -------------
 * Pure analysis + text formatting — no sendMessage/state calls here.
 * processService.js orchestrates the actual two-turn flow:
 *
 *   Turn 1 (image arrives): extractImageDetails() → acknowledge what
 *     was seen + ask "any changes?" (buildAcknowledgmentContext).
 *   Turn 2 (customer answers): interpretCustomizationReply() → if
 *     confidently answering, matchProduct() against the merged details
 *     → buildMatchReplyContext() frames it as a reference match to guide
 *     the customer, never "no match found" (this is a custom print shop —
 *     every stored product is a style reference, not exact inventory).
 *
 * All three AI prompts here (vision_extract, vision_match,
 * customization_interpret) are assembled live from PromptSection at
 * request time — no hardcoded prompt text.
 */

const MAX_REFERENCE_CANDIDATES = 4; // cap distinct candidate products in one vision call
const MAX_IMAGES_PER_PRODUCT = 2;   // cap images per candidate (e.g. front + back)
const NON_PRODUCT_KINDS = ["payment_screenshot", "logo", "other"];

// Parses the model's JSON reply defensively — if a stray trailing
// sentence sneaks past the "reply only JSON" instruction, extract just
// the first complete {...} block instead of failing outright.
const safeParseJson = (raw) => {
  const clean = raw.replace(/```json|```/g, "").trim();
  try {
    return JSON.parse(clean);
  } catch {
    const match = clean.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("No JSON object found in response");
    return JSON.parse(match[0]);
  }
};

const formatRules = (rules) => {
  if (!rules || rules.length === 0) return "";
  return "\nSpecific instructions for this product:\n" + rules.map((r) => `- ${r}`).join("\n");
};

// Pulls the first integer out of a string like "15", "15 pcs", "15ta jersey"
export const parseQuantity = (value) => {
  if (!value) return null;
  const match = String(value).match(/\d+/);
  return match ? parseInt(match[0], 10) : null;
};

export const isNonProductImage = (extraction) => NON_PRODUCT_KINDS.includes(extraction.imageKind);

// ── STEP 1: Extract structured details from the image ──────────────
export const extractImageDetails = async (imageBase64, mimeType, caption) => {
  const jsonFormat = await buildPrompt("vision_extract");
  const prompt = `Look at this image carefully and extract structured details.
${caption ? `Customer caption: "${caption}"` : ""}

${jsonFormat}`;

  // One retry specifically for this step — a parse failure here would
  // otherwise only get another chance if the ENTIRE job retries (which
  // redoes everything, not just this one call). Weaker vision models
  // occasionally ignore the "JSON only" instruction and return prose
  // instead — a quick second attempt, likely landing on a different
  // key/model via normal rotation, resolves most of those without
  // burning a full job retry.
  try {
    const responseText = await generateVisionReply(imageBase64, mimeType, prompt);
    return safeParseJson(responseText);
  } catch (err) {
    logger.warn(`⚠️ Vision extraction produced unparseable JSON, retrying once: ${err.message}`);
    const retryText = await generateVisionReply(imageBase64, mimeType, prompt);
    return safeParseJson(retryText);
  }
};

// ── STEP 2: Match against products — always returns the single closest
// product (never "no match", per this being a custom print shop where
// stored products are reference styles, not exact inventory). Visual
// match (reference photos) when available, text-only fallback otherwise.
export const matchProduct = async (imageBase64, mimeType, caption, extraction) => {
  const products = await Product.find({ isActive: true })
    .select("name description category referenceImages rules pricingTiers");

  if (!products.length) return null; // genuinely nothing to match against yet

  const withRefs = products.filter((p) => p.referenceImages?.length > 0);
  const candidates = withRefs.slice(0, MAX_REFERENCE_CANDIDATES);

  const catalogList = products
    .map((p, i) => `${i + 1}. Name: ${p.name} | Category: ${p.category} | Description: ${p.description}${p.referenceImages?.length ? " [reference photo available]" : ""}`)
    .join("\n");

  const detailsText = (extraction.details || []).join(", ") || "none noted";
  const jsonFormat = await buildPrompt("vision_match");

  try {
    let responseText;

    if (candidates.length > 0) {
      // Build one image block per photo (up to MAX_IMAGES_PER_PRODUCT each),
      // tracking which image-index range belongs to which product — since
      // a product can now contribute more than one photo, a flat 1-to-1
      // numbering no longer works.
      const referenceBlocks = [];
      const productImageRanges = [];
      let imgIndex = 1;

      for (const p of candidates) {
        const imgs = (p.referenceImages || []).slice(0, MAX_IMAGES_PER_PRODUCT);
        const from = imgIndex;
        for (const img of imgs) {
          referenceBlocks.push({
            type: "image_url",
            image_url: { url: `data:${img.mimeType};base64,${img.base64}`, detail: "low" },
          });
          imgIndex++;
        }
        productImageRanges.push({ name: p.name, category: p.category, from, to: imgIndex - 1 });
      }

      const groupedLabels = productImageRanges
        .map((r) => `${r.from === r.to ? `Image ${r.from}` : `Images ${r.from}-${r.to}`}: ${r.name} (${r.category})`)
        .join("\n");

      const prompt = `The FIRST ${referenceBlocks.length} image(s) you see are REFERENCE PRODUCT PHOTOS, grouped by product:
${groupedLabels}

The LAST image is the CUSTOMER'S photo — compare it against the reference photos above.

Extracted details from the customer's photo: kind=${extraction.imageKind}, category=${extraction.category}, print type=${extraction.printType}, colors=${(extraction.colors || []).join(", ") || "unknown"}, specifics=${detailsText}

Full product catalog (for context, not all have reference photos):
${catalogList}

TASK: Pick the single closest matching product to the customer's photo (style, print type, design).
${caption ? `Customer caption: "${caption}"` : ""}

${jsonFormat}`;

      responseText = await generateVisionReply(imageBase64, mimeType, prompt, referenceBlocks);
    } else {
      const prompt = `STORED PRODUCTS:
${catalogList}

EXTRACTED IMAGE DETAILS:
Kind: ${extraction.imageKind}
Category: ${extraction.category}
Print type: ${extraction.printType}
Colors: ${(extraction.colors || []).join(", ") || "unknown"}
Visible text: ${extraction.visibleText || "none"}
Specifics: ${detailsText}
Description: ${extraction.description}

TASK: Pick the single closest matching product from the list above to these extracted details.
${caption ? `Customer caption: "${caption}"` : ""}

${jsonFormat}`;

      responseText = await generateText([{ role: "user", content: prompt }]);
    }

    const result = safeParseJson(responseText);
    const matchedProduct = products[result.productIndex - 1];
    if (!matchedProduct) return null;

    logger.info(`🎯 Closest match: ${matchedProduct.name} (${matchedProduct.category}) | confidence: ${result.confidence}`);
    return { product: matchedProduct, confidence: result.confidence, reason: result.reason };

  } catch (err) {
    logger.warn(`⚠️ Product matching failed: ${err.message}`);
    return null;
  }
};

// ── Interpret whether a text reply is answering "any changes?" ──────
export const interpretCustomizationReply = async (message, pendingExtractions) => {
  const jsonFormat = await buildPrompt("customization_interpret");
  const detailsSummary = pendingExtractions
    .map((e, i) => `Item ${i + 1}: ${(e.details || []).join(", ") || e.description || "no details noted"}`)
    .join("\n");

  const prompt = `The bot previously asked the customer if they want any changes or customization to a design it identified from their photo:
${detailsSummary}

Customer's reply: "${message}"

TASK: Determine if this reply is actually answering that customization question (vs. asking about something unrelated), and if so, whether they want changes and exactly what those changes are.

${jsonFormat}`;

  try {
    const responseText = await generateText([{ role: "user", content: prompt }]);
    return safeParseJson(responseText);
  } catch (err) {
    logger.warn(`⚠️ Customization interpret failed: ${err.message}`);
    return { isAnsweringCustomization: false, hasChanges: false, changes: [] };
  }
};

// Applies the customer's stated changes on top of the original
// extraction — appended as plain-text detail entries rather than trying
// to diff specific named fields, since matching itself just reads text.
export const mergeExtractionWithChanges = (extraction, changes) => {
  if (!changes?.length) return extraction;
  return { ...extraction, details: [...(extraction.details || []), ...changes] };
};

// ── Context builders — pure text formatting, no AI calls ────────────

// Turn 1: acknowledge what was seen in one or more images, ask about
// customization. No pricing yet.
export const buildAcknowledgmentContext = (extractions, caption) => {
  const parts = extractions
    .map((e, i) => {
      const label = extractions.length > 1 ? `Item ${i + 1}: ` : "";
      const print = e.printType && e.printType !== "unknown" ? e.printType : "unknown print type";
      const colors = (e.colors || []).join(", ");
      const specifics = (e.details || []).join(", ");
      return [
        `${label}${e.imageKind}`,
        // Labeled as a guess — cut/style alone often isn't a reliable
        // signal for which sport a jersey is for (e.g. basketball vs
        // volleyball vs football all look similar), so this should
        // never be stated to the customer as a confident fact.
        e.category && e.category !== "unknown" ? `possible category (unconfirmed guess): ${e.category}` : null,
        print,
        colors ? `colors: ${colors}` : null,
        specifics ? `details: ${specifics}` : null,
      ].filter(Boolean).join(" | ");
    })
    .join("\n");

  return `[CUSTOMER SENT ${extractions.length > 1 ? "IMAGES" : "AN IMAGE"} — product design]
${parts}
${caption ? `Customer caption: "${caption}"` : ""}

Instructions:
- Open with a short natural compliment that mentions the colors — e.g. "Nice design sir! Blue-white combination ramro cha"
- Then give a SHORT description of what you see — colors, sleeve type, neck type, print placement. Keep it to one line, not a long list
- Do NOT name a specific sport (football, basketball, volleyball, etc.) unless it's clearly evident — a visible team/league name or logo, or the customer's own caption/message stating it. The "possible category" above is only an unconfirmed guess, cut/style alone is not reliable enough to state as fact. If unsure, just say "jersey design" / "design" generically instead of guessing a sport
- Ask if they'd like any changes or customization to this design
- Do NOT mention add-ons (polo neck, full sleeve, shorts, track) yet — those only come up after the product type and quantity are confirmed
- Do NOT quote a price yet — wait for their answer first`;
};

// Turn 2 (or same-turn if the customer answered upfront): frame the
// closest match as a reference to guide the customer, with pricing.
export const buildMatchReplyContext = async (results) => {
  const blocks = results.map(({ product, confidence, reason, changesApplied }) => {
    if (!product) {
      return `[NO PRODUCTS IN CATALOG YET]
Instructions:
- Acknowledge the design, say a team member will follow up with exact pricing
- Ask for quantity so we can follow up`;
    }

    const rulesText = formatRules(product.rules);

    return `[CLOSEST REFERENCE MATCH]
Closest product: ${product.name}
Category: ${product.category}
Description: ${product.description}
Match confidence: ${Math.round((confidence || 0) * 100)}%
${changesApplied?.length ? `Customer requested changes: ${changesApplied.join(", ")}` : ""}
${rulesText}

Instructions:
- This is a REFERENCE match, not exact inventory — every print is customized, so frame it that way
- Something like "closest style we have is X, we'll customize it exactly to what you want"
- Never say "we don't have this" or "no exact match" — always guide toward this reference
- Use the pricing tables already in your instructions to quote a price for this product's category/print type — do not invent a number, and don't quote a price until quantity is known
- Ask about any remaining customization (name, number, logo) if not already covered`;
  });

  return blocks.join("\n\n");
};

// Non-product images (payment screenshots, logos, unrelated photos) skip
// the whole customization/matching flow entirely.
export const buildNonProductContext = (extraction, caption, interestedProduct) => {
  if (extraction.imageKind === "logo") {
    const productLine = interestedProduct
      ? `\nCustomer already showed interest in: ${interestedProduct}. Confirm against THIS product instead of asking generically — something like "tei ${interestedProduct} ma ho sir, logo/number print garne? ki aru jersey ma?"`
      : "";

    return `[CUSTOMER SENT A LOGO IMAGE]
${caption ? `Customer caption: "${caption}"` : ""}
${productLine}

Instructions:
- Just briefly agree/confirm the logo is received — ONE short line, do NOT describe the logo in detail
- ${interestedProduct ? "Confirm which product this logo should go on, referencing what they already showed interest in (don't ask from scratch)" : "Ask which jersey/product they want this on (sport, plain or design, quantity)"}`;
  }

  return `[CUSTOMER SENT AN IMAGE]
Kind: ${extraction.imageKind}
Vision description: ${extraction.description}
${caption ? `Customer caption: "${caption}"` : ""}

Instructions:
- Acknowledge what you actually see
- If payment screenshot → confirm payment, ask order details
- If NOT product related → respond naturally, guide back to business`;
};