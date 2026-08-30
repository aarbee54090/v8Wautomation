import express from "express";
import ActionWord from "../models/ActionWord.js";
import { clearKeywordCache } from "../services/ai/intentService.js";

const router = express.Router();

// GET /api/action-words
router.get("/", async (req, res) => {
  const words = await ActionWord.find().sort({ word: 1 });
  res.json({ success: true, data: words });
});

// POST /api/action-words — Body: { "word": "pathau" }
router.post("/", async (req, res) => {
  try {
    const { word } = req.body;
    if (!word) return res.status(400).json({ success: false, message: "word is required" });

    const created = await ActionWord.create({ word });
    clearKeywordCache();
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ success: false, message: `"${req.body.word}" already exists` });
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/action-words/:id — Body: { "word": "..." }
router.put("/:id", async (req, res) => {
  try {
    const { word } = req.body;
    if (!word) return res.status(400).json({ success: false, message: "word is required" });

    const updated = await ActionWord.findByIdAndUpdate(req.params.id, { word }, { new: true, runValidators: true });
    if (!updated) return res.status(404).json({ success: false, message: "Not found" });

    clearKeywordCache();
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/action-words/:id
router.delete("/:id", async (req, res) => {
  const deleted = await ActionWord.findByIdAndDelete(req.params.id);
  if (!deleted) return res.status(404).json({ success: false, message: "Not found" });
  clearKeywordCache();
  res.json({ success: true, message: "Deleted" });
});

export default router;
