import mongoose from "mongoose";

/**
 * MediaCategory.js
 * ----------------
 * One document per category (football, basketball, payment, sample,
 * location, printing_sample, or any new one you invent from the
 * frontend).
 *
 * Shape:
 * {
 *   "category": "football",
 *   "caption": "⚽ Football Jersey Designs — customize garnu milxa! 🔥",
 *   "images": ["https://...", "https://..."],
 *   "categoryWords": ["football design", "football jersey", "football sample"]
 * }
 *
 * `categoryWords` is what routes an incoming message to THIS category —
 * fully data-driven: add a new category + its own categoryWords and it
 * becomes triggerable immediately, no code change needed.
 *
 * `images` can be empty — used for text-only categories like "location"
 * where the caption itself carries the Google Maps link.
 */
const mediaCategorySchema = new mongoose.Schema(
  {
    category: { type: String, required: true, unique: true, trim: true, lowercase: true },
    caption: { type: String, default: "" },
    images: [{ type: String }],
    categoryWords: [{ type: String, trim: true, lowercase: true }],
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.models.MediaCategory ||
  mongoose.model("MediaCategory", mediaCategorySchema);
