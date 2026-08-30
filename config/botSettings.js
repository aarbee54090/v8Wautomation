import { normalizeJid } from "../utils/normalizeJid.js";
import { getNumberAutomation, setNumberAutomation } from "../services/automationManager.js";

/**
 * botSettings.js
 * ---------------
 * Thin wrapper kept for backward compatibility with existing callers
 * (messageController.js, imageController.js, botController.js).
 * The real, DB-backed logic now lives in services/automationManager.js —
 * per-number settings persist across restarts and are CRUD-editable
 * via /api/automation/numbers.
 */

export const setBotStatus = async (jid, automation) => {
  const cleanJid = normalizeJid(jid);
  const doc = await setNumberAutomation(cleanJid, automation);
  console.log("📦 Bot status updated:", cleanJid, "→ automation:", doc.automationEnabled);
  return doc;
};

export const getBotStatus = async (jid) => {
  const cleanJid = normalizeJid(jid);
  const automation = await getNumberAutomation(cleanJid);
  return { automation };
};
