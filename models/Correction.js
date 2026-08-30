import mongoose from "mongoose";

/**
 * Correction.js — MongoDB Model
 * ------------------------------
 * Stores AI mistakes + human corrections.
 * Used to improve future responses via RAG.
 */
const correctionSchema = new mongoose.Schema(
  {
    // Original customer message that triggered bad reply
    customerMessage: {
      type: String,
      required: true,
    },

    // What AI replied (the bad/wrong response)
    badReply: {
      type: String,
      required: true,
    },

    // Your corrected version of what bot should have said
    correction: {
      type: String,
      required: true,
    },

    // Vector embedding of customerMessage (for semantic search)
    embedding: {
      type: [Number],
      default: [],
    },

    // How many times this correction has been used
    usageCount: {
      type: Number,
      default: 0,
    },

    // Optional tag for categorizing mistakes
    tag: {
      type: String,
      enum: ["pricing", "language", "tone", "product", "flow", "other"],
      default: "other",
    },
  },
  { timestamps: true }
);

export default mongoose.model("Correction", correctionSchema);