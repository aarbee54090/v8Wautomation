import mongoose from "mongoose";

// ── Pricing tier: e.g. { qtyMin: 5, qtyMax: 10, pricePerPce: 1500 }
const pricingTierSchema = new mongoose.Schema(
  {
    qtyMin:      { type: Number, required: true }, // e.g. 5
    qtyMax:      { type: Number, required: true }, // e.g. 10
    pricePerPce: { type: Number, required: true }, // e.g. 1500
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    // ── Basic Info ────────────────────────────────────────────────
    name: {
      type: String,
      required: true,
      trim: true,
      // e.g. "Jersey", "Hoodie", "Pen", "Copy"
    },

    // What makes this exact product/jersey different from others —
    // used for display AND as the primary signal the AI matches a
    // customer's photo against (print type, style, distinguishing
    // details). Be specific here.
    description: {
      type: String,
      required: true,
      // e.g. "Full sublimation football jersey with vibrant full body
      // print, V-neck collar, mesh side panels"
    },

    category: {
      type: String,
      required: true,
      trim: true,
      // e.g. "Full Sublimation", "Half Sublimation", "Ball Pen", "Ink Pen"
    },

    // ── Quantity-based Pricing Tiers ──────────────────────────────
    // e.g. [
    //   { qtyMin: 5,  qtyMax: 10, pricePerPce: 1500 },
    //   { qtyMin: 11, qtyMax: 16, pricePerPce: 1450 },
    // ]
    pricingTiers: {
      type: [pricingTierSchema],
      default: [],
    },

    // ── Status ────────────────────────────────────────────────────
    isActive: { type: Boolean, default: true },

    // ── Product-Rule fields (merged from the old RuleMemory system) ─
    // Reference photos used to visually match this exact product
    // against a customer's photo.
    referenceImages: [
      {
        label: String,       // e.g. "front view", "back print"
        base64: String,
        mimeType: { type: String, default: "image/jpeg" },
      },
    ],

    // Specific talking points/instructions to follow once this product
    // is matched (e.g. "mention 6-month warranty", "ask for jersey size")
    rules: { type: [String], default: [] },
  },
  { timestamps: true }
);

// Text index for search
productSchema.index({ name: "text", description: "text", category: "text" });

export default mongoose.model("Product", productSchema);
