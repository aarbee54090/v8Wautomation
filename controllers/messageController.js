import { normalizeJid } from "../utils/normalizeJid.js";
import { bufferMessage } from "../services/messageBufferService.js";
import { shouldProcess } from "../services/automationManager.js";

export const handleIncomingMessage = async (jid, text, name) => {
  const cleanJid = normalizeJid(jid);

  console.log(`📥 Incoming from ${name} (${cleanJid}): ${text}`);

  // ── Check global + per-number automation ──────────────────────────
  if (!(await shouldProcess(cleanJid))) return;

  console.log("✅ Automation ON — buffering message...");
  await bufferMessage(cleanJid, text);
};
