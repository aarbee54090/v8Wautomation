import mongoose from "mongoose";

/**
 * ChatAutomation.js
 * -----------------
 * Per-number automation override. Only checked/matters when the
 * GLOBAL BotSettings.automationEnabled is true — lets you silence the
 * bot for one specific customer (e.g. while you chat with them
 * manually) without touching anyone else.
 *
 * No document for a jid = automation ON for that number (default).
 */
const chatAutomationSchema = new mongoose.Schema(
  {
    jid: { type: String, required: true, unique: true, trim: true },
    automationEnabled: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.models.ChatAutomation ||
  mongoose.model("ChatAutomation", chatAutomationSchema);
