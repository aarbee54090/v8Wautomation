import mongoose from "mongoose";

/**
 * conversationState.js — MongoDB Model
 * -------------------------------------
 * Tracks where each customer is in the sales journey.
 *
 * Stages:
 *   NEW                  → first message, no interest shown yet
 *   INTERESTED           → customer mentioned a product
 *   COLLECTING_INFO      → bot is asking questions (qty, quality, color)
 *   READY_FOR_DESIGN     → all info collected, ready to show designs
 *   ORDERING             → customer agreed, collecting order details
 *   COMPLETED            → order placed, payment received
 *   AWAITING_CUSTOMIZATION → bot asked "any changes?" after an image,
 *                            waiting on the customer's next message
 */

const conversationStateSchema = new mongoose.Schema(
  {
    jid: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },

    stage: {
      type: String,
      enum: ["NEW", "INTERESTED", "COLLECTING_INFO", "READY_FOR_DESIGN", "ORDERING", "COMPLETED", "AWAITING_CUSTOMIZATION"],
      default: "NEW",
    },

    // Which product is customer interested in (football, futsal, etc.)
    interestedProduct: {
      type: String,
      default: null,
    },

    // What info has been collected so far
    collectedInfo: {
      quantity:  { type: String, default: null },
      quality:   { type: String, default: null },
      color:     { type: String, default: null },
      size:      { type: String, default: null },
      logo:      { type: String, default: null },
      delivery:  { type: String, default: null },
    },

    // Extracted image details awaiting the customer's answer to "any
    // customization?" (stage === AWAITING_CUSTOMIZATION). Cleared once
    // answered, or auto-expires (see PENDING_EXPIRY_MS in processService.js).
    pendingImageAnalysis: [
      {
        imageId: { type: mongoose.Schema.Types.ObjectId, ref: "ImageMessage" },
        extraction: { type: mongoose.Schema.Types.Mixed },
      },
    ],
    pendingImageAnalysisAt: { type: Date, default: null },

    // Full stage history log
    stageHistory: [
      {
        stage:     String,
        changedAt: { type: Date, default: Date.now },
        reason:    String,
      },
    ],

    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export default mongoose.model("ConversationState", conversationStateSchema);