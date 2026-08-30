import mongoose from "mongoose";

/**
 * UnresolvedMessage.js
 * --------------------
 * When WhatsApp delivers a message from an @lid (privacy-masked)
 * identity and it can't be resolved to a real phone number after both
 * legitimate resolution attempts, there's no JID to reply to
 * automatically. Rather than losing that message with just a log line,
 * it's recorded here for manual follow-up.
 *
 * Deliberately does NOT store the full raw Baileys message object —
 * for image/video messages that could include large base64 media
 * payloads, bloating this collection. Just the text/caption and basic
 * metadata needed for a human to follow up.
 */
const unresolvedMessageSchema = new mongoose.Schema(
  {
    lidJid: { type: String, required: true },
    messageId: String,
    senderName: String,
    messageText: String,
    messageType: { type: String, default: "text" }, // text | image | video | other

    resolutionAttempts: { type: Number, default: 0 },
    resolutionStatus: {
      type: String,
      enum: ["unresolved", "manually_resolved"],
      default: "unresolved",
    },

    reviewed: { type: Boolean, default: false },
    manuallyResolvedJid: { type: String, default: null },
  },
  { timestamps: true }
);

export default mongoose.models.UnresolvedMessage ||
  mongoose.model("UnresolvedMessage", unresolvedMessageSchema);