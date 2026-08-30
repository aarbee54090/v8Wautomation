import mongoose from "mongoose";

/**
 * LidMapping.js
 * -------------
 * Our OWN persistent record of every @lid identity we've successfully
 * resolved to a real phone-number JID — separate from (and more stable
 * than) Baileys' internal signalRepository cache.
 *
 * Real-world evidence: the same LID identity was observed flipping
 * between "resolves fine" and "fails" across different message
 * redeliveries within the same session — Baileys' own cache isn't
 * reliably sticky even for mappings it already confirmed minutes
 * earlier. This collection is checked FIRST on every lookup and
 * survives restarts, so once we've confirmed a mapping once, we never
 * have to gamble on Baileys' cache for that identity again.
 */
const lidMappingSchema = new mongoose.Schema(
  {
    lidJid: { type: String, required: true, unique: true },
    resolvedJid: { type: String, required: true },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export default mongoose.models.LidMapping ||
  mongoose.model("LidMapping", lidMappingSchema);