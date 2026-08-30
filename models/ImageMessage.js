import mongoose from "mongoose";

/**
 * ImageMessage.js — MongoDB Model
 * --------------------------------
 * Stores every image received from customers.
 * Includes AI analysis result and rule applied.
 */
const imageMessageSchema = new mongoose.Schema(
  {
    // Who sent the image
    jid: { type: String, required: true, index: true },
    senderName: { type: String, default: null },

    // Image data
    imageBase64: { type: String, required: true },  // base64 encoded
    mimeType: { type: String, default: "image/jpeg" },
    caption: { type: String, default: null },        // caption if customer added one

    // AI analysis result
    analysis: {
      type: {
        type: String,
        enum: [
          "payment_screenshot",
          "logo_upload",
          "design_inspiration",
          "jersey_reference",
          "unknown",
        ],
        default: "unknown",
      },
      confidence: { type: Number, default: 0 },      // 0.0 - 1.0
      description: { type: String, default: null },  // GPT-4o description
      rawJson: { type: mongoose.Schema.Types.Mixed }, // full GPT-4o response
    },

    // Which rule was applied
    appliedRule: { type: String, default: null },

    // Stage updated to after this image
    stageUpdatedTo: { type: String, default: null },

    // Bot reply generated
    botReply: { type: String, default: null },
  },
  { timestamps: true }
);

export default mongoose.model("ImageMessage", imageMessageSchema);