import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ["user", "assistant"],
    },
    content: String,
  },
  { timestamps: true }
);

const chatMemorySchema = new mongoose.Schema(
  {
    jid: { type: String, required: true, unique: true }, // WhatsApp user id
    messages: [messageSchema],
  },
  { timestamps: true }
);

export default mongoose.model("ChatMemory", chatMemorySchema);