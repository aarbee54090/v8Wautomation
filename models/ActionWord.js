import mongoose from "mongoose";

/**
 * ActionWord.js
 * -------------
 * Flat, common list — one document per word ("send", "pathau", "dekhau",
 * "give", "share", ...), the same list used regardless of product or
 * category. A message must contain at least one ActionWord AND match a
 * specific MediaCategory's own categoryWords for the bot to send media.
 */
const actionWordSchema = new mongoose.Schema(
  {
    word: { type: String, required: true, unique: true, trim: true, lowercase: true },
  },
  { timestamps: true }
);

export default mongoose.models.ActionWord ||
  mongoose.model("ActionWord", actionWordSchema);
