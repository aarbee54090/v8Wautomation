import express from "express";
import { resetSession, getConnectionStatus } from "../services/sessionManager.js";
import { setGlobalAutomation, isGlobalAutomationOn } from "../services/automationManager.js";

const router = express.Router();

/**
 * GET /api/session/status
 * Returns current WhatsApp connection + automation status
 */
router.get("/status", async (req, res) => {
  res.json({
    success: true,
    connection: getConnectionStatus(),           // "connected" | "disconnected" | "connecting"
    automation: await isGlobalAutomationOn(),     // true | false
  });
});

/**
 * POST /api/session/reset
 * Deletes Mongo auth + restarts Baileys + emits fresh QR via Socket.io
 */
router.post("/reset", async (req, res) => {
  try {
    await resetSession();
    res.json({
      success: true,
      message: "Session reset — scan QR on dashboard to reconnect",
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * POST /api/session/automation
 * Body: { "automation": true | false }
 * Turns global automation ON or OFF
 * (Same effect as PATCH /api/automation/global/toggle — kept for
 * backward compatibility with the existing dashboard.)
 */
router.post("/automation", async (req, res) => {
  const { automation } = req.body;

  if (typeof automation === "undefined") {
    return res.status(400).json({
      success: false,
      message: "automation field is required (true or false)",
    });
  }

  const status = automation === true || automation === "true";

  try {
    const result = await setGlobalAutomation(status);
    res.json({
      success: true,
      automation: result,
      message: `Global automation ${result ? "enabled ✅" : "disabled ⛔"}`,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
