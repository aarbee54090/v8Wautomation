import { saveCorrection } from "../services/correctionService.js";
import Correction from "../models/Correction.js";

// POST /api/corrections/save
export const addCorrection = async (req, res) => {
  const { customerMessage, badReply, correction, tag } = req.body;

  if (!customerMessage || !badReply || !correction) {
    return res.status(400).json({
      success: false,
      message: "customerMessage, badReply and correction are all required",
    });
  }

  try {
    const saved = await saveCorrection({ customerMessage, badReply, correction, tag });
    res.json({ success: true, data: saved });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/corrections — list all corrections
export const getAllCorrections = async (req, res) => {
  try {
    const corrections = await Correction.find()
      .select("-embedding") // don't send embedding vectors to client
      .sort({ createdAt: -1 });
    res.json({ success: true, count: corrections.length, data: corrections });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// DELETE /api/corrections/:id
export const deleteCorrection = async (req, res) => {
  try {
    await Correction.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: "Correction deleted" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};