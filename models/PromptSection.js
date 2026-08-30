import mongoose from "mongoose";

/**
 * PromptSection.js
 * ----------------
 * A single editable block of an AI prompt. Every AI-facing prompt in
 * the app is assembled from these at request time — no prompt text is
 * hardcoded in the services anymore.
 *
 * `purpose` selects which assembled prompt this section belongs to:
 *   - "conversation"           → the main customer-facing reply prompt
 *   - "intent_classifier"      → services/ai/intentService.js
 *   - "vision_extract"         → services/ruleEngine.js (step 1: describe image)
 *   - "vision_match"           → services/ruleEngine.js (step 2: match product)
 *   - "customization_interpret" → services/ruleEngine.js (interpret the
 *                                 customer's reply to "any changes?")
 *
 * `isLocked` sections hold the JSON-output-format instructions that
 * downstream code parses (JSON.parse, specific field names). They're
 * auto-synced from code (see services/promptBootstrap.js) on server
 * startup, visible in the UI, but not editable/deletable from the API
 * — editing them could silently break parsing. Everything else
 * (business name, tone, examples) is fully free-form CRUD.
 *
 * `content` may include {{PRICING_LIST}} (conversation purpose only)
 * — replaced with the live, formatted product price list at build time.
 */
const promptSectionSchema = new mongoose.Schema(
  {
    // Unique machine key, e.g. "payment_rule", "intent_json_format"
    key: { type: String, required: true, unique: true, trim: true },

    // Which assembled prompt this section belongs to
    purpose: {
      type: String,
      required: true,
      enum: ["conversation", "intent_classifier", "vision_extract", "vision_match", "customization_interpret"],
      default: "conversation",
    },

    // Free-form grouping label for the frontend UI (filter/tab)
    category: { type: String, trim: true, default: "custom" },

    // Display label shown above the section content
    title: { type: String, default: "", trim: true },

    // The actual prompt text for this section
    content: { type: String, required: true },

    // Controls assembly order (lower = earlier in the prompt)
    order: { type: Number, default: 0 },

    // Toggle a section off without deleting it
    isActive: { type: Boolean, default: true },

    // Locked = structural (JSON format contract). Auto-managed by
    // promptBootstrap.js, not editable via the CRUD API.
    isLocked: { type: Boolean, default: false },

    // Free-form list of trigger/action words tied to this section —
    // metadata only, doesn't affect assembly.
    keywords: [{ type: String, trim: true }],
  },
  { timestamps: true }
);

export default mongoose.models.PromptSection ||
  mongoose.model("PromptSection", promptSectionSchema);
