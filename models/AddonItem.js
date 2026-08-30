import mongoose from "mongoose";

/**
 * AddonItem.js
 * ------------
 * Extra charges layered on top of a base package price — e.g. DTF logo
 * print, stripes, full sleeve, plain shorts. Each has one exact price
 * (no more "+60" ambiguity), looked up by the pricing calculator
 * (services/pricingCalculator.js) instead of the AI estimating it from
 * prompt text.
 */
const addonItemSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      // e.g. "DTF Logo Print", "Stripes", "Full Sleeve", "Plain Shorts"
    },

    price: {
      type: Number,
      required: true,
      // Exact price in Rs. — no "+" ambiguity, this is the real number.
    },

    // "per_piece" — multiplied by the jersey quantity (e.g. DTF logo,
    //   stripes, full sleeve, polo neck — applied to every jersey).
    // "per_item" — a standalone quantity of its own, independent of
    //   jersey count (e.g. plain track, plain shorts bought separately).
    unit: {
      type: String,
      enum: ["per_piece", "per_item"],
      default: "per_piece",
    },

    category: { type: String, trim: true, default: "" },

    description: { type: String, trim: true, default: "" },

    rules: { type: [String], default: [] },

    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.models.AddonItem ||
  mongoose.model("AddonItem", addonItemSchema);