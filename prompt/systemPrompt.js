import Product from "../models/Product.js";
import AddonItem from "../models/AddonItem.js";
import PromptSection from "../models/PromptSection.js";

// Formats products into a compact, readable price list for the AI —
// cheaper on tokens and easier for the model to scan than raw JSON.
const formatPricingList = (products) => {
  if (!products.length) return "No pricing data available right now.";

  return products
    .map((p) => {
      const category = p.category ? ` (${p.category})` : "";
      const tiers = (p.pricingTiers || [])
        .map((t) => `${t.qtyMin}-${t.qtyMax} pcs = Rs.${t.pricePerPce}/pce`)
        .join(", ");
      return `- ${p.name}${category}: ${tiers || "pricing on request"}`;
    })
    .join("\n");
};

// Formats add-on items into a compact real-price list — before this,
// the AI had ZERO visibility into AddonItem prices at all and was
// inventing numbers (e.g. quoting Rs.800 for shorts configured at
// Rs.200). Same fix pattern as the product pricing list above.
const formatAddonList = (addons) => {
  if (!addons.length) return "No add-on items configured yet.";

  return addons
    .map((a) => {
      const unit = a.unit === "per_piece" ? "per piece" : "per item";
      const desc = a.description ? ` — ${a.description}` : "";
      return `- ${a.name}: Rs. ${a.price} (${unit})${desc}`;
    })
    .join("\n");
};

// Renders one section. Sections with an empty title skip the divider
// (used for short standalone lines like the identity intro).
const renderSection = (section, pricingList, addonList) => {
  const content = section.content
    .replace("{{PRICING_LIST}}", pricingList)
    .replace("{{ADDON_LIST}}", addonList);

  if (!section.title || !section.title.trim()) {
    return content;
  }

  return [
    "\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501",
    section.title,
    "\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501",
    content,
  ].join("\n");
};

/**
 * buildPrompt
 * -----------
 * Assembles a live AI prompt from all active PromptSection documents
 * for the given `purpose`, ordered by `order`. No hardcoded default
 * content — sections are added by hand through the Prompt Manager (or
 * auto-synced only for the structural `isLocked` sections, see
 * services/promptBootstrap.js).
 *
 * Two placeholders get replaced with live data on the "conversation"
 * purpose: {{PRICING_LIST}} (Product pricing tiers) and {{ADDON_LIST}}
 * (AddonItem prices) — drop either into any section's content to show
 * real, current data instead of the AI guessing.
 *
 * `isFirstMessage` (conversation purpose only): when false, sections
 * tagged `category: "greeting"` are skipped — so a "Namaste" section
 * only ever fires on the customer's actual first message, not every
 * single reply.
 *
 * If a purpose has zero active sections, returns a bare one-line
 * fallback so the bot never goes out with a completely blank prompt —
 * not a "defaults system", just a safety net.
 */
export const buildPrompt = async (purpose = "conversation", { isFirstMessage = true } = {}) => {
  let sections = await PromptSection.find({ purpose, isActive: true }).sort({ order: 1 }).lean();

  if (purpose === "conversation" && !isFirstMessage) {
    sections = sections.filter((s) => s.category !== "greeting");
  }

  if (!sections.length) {
    return "You are a helpful AI assistant.";
  }

  let pricingList = "";
  let addonList = "";
  if (purpose === "conversation") {
    const [products, addons] = await Promise.all([
      Product.find({ isActive: true }).lean(),
      AddonItem.find({ isActive: true }).lean(),
    ]);
    pricingList = formatPricingList(products);
    addonList = formatAddonList(addons);
  }

  return sections.map((s) => renderSection(s, pricingList, addonList)).join("\n\n");
};

// Backward-compatible alias — the main customer-facing prompt.
export const buildSystemPrompt = (isFirstMsg = true) => buildPrompt("conversation", { isFirstMessage: isFirstMsg });