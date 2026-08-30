import PromptSection from "../models/PromptSection.js";
import logger from "../utils/logger.js";

/**
 * promptBootstrap.js
 * ------------------
 * The ONLY hardcoded prompt text left in the app — and it's not
 * business content, it's structural: the exact JSON shape downstream
 * code parses with JSON.parse() and reads specific field names from.
 *
 * These are synced into PromptSection (isLocked: true) on every server
 * startup, so they're visible in the Prompt Manager UI (and assembled
 * alongside the free-form business sections), but the CRUD API blocks
 * editing/deleting them — this file is the single source of truth,
 * always wins on sync.
 *
 * Everything else (business name, tone, intent examples, sport
 * categories, behavior rules...) lives entirely in the database,
 * added by hand through the Prompt Manager — no default content is
 * seeded for those.
 */
const LOCKED_SECTIONS = [
  {
    key: "intent_json_format",
    purpose: "intent_classifier",
    title: "Output Format (locked)",
    order: 999,
    content: `Reply ONLY with valid JSON. No markdown. No explanation.

A short reply that is just a number or a number with a unit (e.g. "15", "15 ota", "15 pcs", "20 wota") is the customer answering a quantity question — set intent to "give_info" and put the number in extracted.quantity.

Format:
{
  "intent": "browse_product" | "request_design" | "give_info" | "payment" | "general",
  "product": "<short product name or null>",
  "extracted": {
    "quantity": "string or null",
    "quality": "string or null",
    "color": "string or null",
    "size": "string or null"
  }
}`,
  },
  {
    key: "vision_extract_json_format",
    purpose: "vision_extract",
    title: "Output Format (locked)",
    order: 999,
    content: `Your entire response must be ONLY the JSON object below — no description, no explanation, no reasoning, nothing before or after it. Do not describe the image in words first. Start your response with { and end with }.

{
  "imageKind": "<product | logo | payment_screenshot | design_reference | other>",
  "category": "<free text — e.g. football jersey, futsal jersey, ball pen, ceramic mug, hoodie, cap>",
  "printType": "<free text — e.g. full sublimation, half sublimation, screen print, DTF, embroidery, engraving, plain>",
  "colors": ["<dominant colors visible>"],
  "visibleText": "<any team name, number, brand text visible, or empty string>",
  "details": ["<short specific observations about THIS item — collar/neck type, sleeve type, print placement, panel style, or anything else relevant. Only note what genuinely applies to this kind of item — don't force irrelevant fields.>"],
  "description": "<1-2 sentence plain description of what's in the image>"
}`,
  },
  {
    key: "vision_match_json_format",
    purpose: "vision_match",
    title: "Output Format (locked)",
    order: 999,
    content: `This is a custom print shop — every stored product is a reference style, not exact inventory. Always pick the SINGLE closest matching product from the list, even if it's not a perfect match. Never say there is no match.

Your entire response must be ONLY the JSON object below — no description, no explanation, nothing before or after it.

{
  "productIndex": <1-based index into the product catalog list — always pick one, never null>,
  "confidence": <0.0 to 1.0 — how close the match genuinely is>,
  "reason": "<brief reason this is the closest match>"
}`,
  },
  {
    key: "customization_interpret_json_format",
    purpose: "customization_interpret",
    title: "Output Format (locked)",
    order: 999,
    content: `Reply ONLY with valid JSON:
{
  "isAnsweringCustomization": true or false,
  "hasChanges": true or false,
  "changes": ["<short specific change requests, e.g. \\"full sleeve instead of half\\" — empty array if no changes>"],
  "quantity": "<quantity mentioned in this reply, as a plain number string, or null if not mentioned>"
}`,
  },
];

// ── Sync locked sections into the DB — always overwrites with the
// current code constant, so this file is always the source of truth.
export const ensureLockedSections = async () => {
  for (const section of LOCKED_SECTIONS) {
    await PromptSection.findOneAndUpdate(
      { key: section.key },
      { ...section, isLocked: true, isActive: true },
      { upsert: true, new: true }
    );
  }
  logger.info(`✅ ${LOCKED_SECTIONS.length} locked prompt sections synced`);
};