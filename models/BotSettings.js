import mongoose from "mongoose";

/**
 * BotSettings.js
 * --------------
 * Singleton document controlling GLOBAL automation.
 * automationEnabled: false → bot stays silent for EVERY customer,
 * regardless of any per-number override.
 */
const botSettingsSchema = new mongoose.Schema(
  {
    _id: { type: String, default: "settings" },
    automationEnabled: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.models.BotSettings ||
  mongoose.model("BotSettings", botSettingsSchema);
