import express from "express";
import ChatAutomation from "../models/ChatAutomation.js";
import {
  isGlobalAutomationOn,
  setGlobalAutomation,
  getNumberAutomation,
  setNumberAutomation,
  clearAutomationCache,
} from "../services/automationManager.js";

const router = express.Router();

// ── GLOBAL ──────────────────────────────────────────────────────────

// GET /api/automation/global
router.get("/global", async (req, res) => {
  res.json({ success: true, automationEnabled: await isGlobalAutomationOn() });
});

// PUT /api/automation/global — Body: { "automationEnabled": true|false }
router.put("/global", async (req, res) => {
  const { automationEnabled } = req.body;
  if (typeof automationEnabled !== "boolean") {
    return res.status(400).json({ success: false, message: "automationEnabled (boolean) is required" });
  }
  const result = await setGlobalAutomation(automationEnabled);
  res.json({ success: true, automationEnabled: result });
});

// PATCH /api/automation/global/toggle
router.patch("/global/toggle", async (req, res) => {
  const current = await isGlobalAutomationOn();
  const result = await setGlobalAutomation(!current);
  res.json({ success: true, automationEnabled: result });
});

// ── PER-NUMBER ──────────────────────────────────────────────────────

// GET /api/automation/numbers — list every number with a stored override
router.get("/numbers", async (req, res) => {
  const items = await ChatAutomation.find().sort({ jid: 1 });
  res.json({ success: true, data: items });
});

// GET /api/automation/numbers/:jid
router.get("/numbers/:jid", async (req, res) => {
  const automationEnabled = await getNumberAutomation(req.params.jid);
  res.json({ success: true, jid: req.params.jid, automationEnabled });
});

// POST /api/automation/numbers — Body: { "jid": "...", "automationEnabled": true|false }
router.post("/numbers", async (req, res) => {
  try {
    const { jid, automationEnabled } = req.body;
    if (!jid) return res.status(400).json({ success: false, message: "jid is required" });

    const doc = await setNumberAutomation(jid, automationEnabled ?? true);
    res.status(201).json({ success: true, data: doc });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/automation/numbers/:jid — Body: { "automationEnabled": true|false }
router.put("/numbers/:jid", async (req, res) => {
  try {
    const { automationEnabled } = req.body;
    if (typeof automationEnabled !== "boolean") {
      return res.status(400).json({ success: false, message: "automationEnabled (boolean) is required" });
    }
    const doc = await setNumberAutomation(req.params.jid, automationEnabled);
    res.json({ success: true, data: doc });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PATCH /api/automation/numbers/:jid/toggle
router.patch("/numbers/:jid/toggle", async (req, res) => {
  try {
    const current = await getNumberAutomation(req.params.jid);
    const doc = await setNumberAutomation(req.params.jid, !current);
    res.json({ success: true, data: doc });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/automation/numbers/:jid — remove override (reverts to default ON)
router.delete("/numbers/:jid", async (req, res) => {
  const deleted = await ChatAutomation.findOneAndDelete({ jid: req.params.jid });
  clearAutomationCache(req.params.jid);
  if (!deleted) return res.status(404).json({ success: false, message: "No override found for this number" });
  res.json({ success: true, message: "Override removed — automation back to default (ON)" });
});

export default router;
