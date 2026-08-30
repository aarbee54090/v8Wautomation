import mongoose from "mongoose";

/**
 * AuthState.js
 * ------------
 * Stores Baileys WhatsApp auth state in MongoDB.
 * Replaces local auth/ folder — survives Render restarts.
 *
 * Two collections used:
 *   - authCreds: single document with credentials
 *   - authKeys:  signal key store (many documents)
 */

// ── Credentials (single document) ────────────────────────────────────
const authCredsSchema = new mongoose.Schema(
  {
    _id:  { type: String, default: "creds" },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true }
);

// ── Signal Keys (many documents, one per key type+id) ─────────────────
const authKeySchema = new mongoose.Schema(
  {
    _id:  { type: String },   // format: "type:id" e.g. "pre-key:1"
    type: { type: String, required: true },
    keyId:{ type: String, required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true }
);

export const AuthCreds = mongoose.models.AuthCreds ||
  mongoose.model("AuthCreds", authCredsSchema);

export const AuthKey = mongoose.models.AuthKey ||
  mongoose.model("AuthKey", authKeySchema);