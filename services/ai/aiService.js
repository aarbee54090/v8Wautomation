/**
 * aiService.js
 * ------------
 * Drop-in replacement. Same external interface as before.
 * generateReply and generateVisionReply signatures unchanged.
 */

import { generateText, generateVision } from "./aiRouter.js";
import { getHistory, saveMessage }       from "../memoryService.js";
import { findSimilarCorrections }        from "../correctionService.js";
import { buildSystemPrompt }             from "../../prompt/systemPrompt.js";
import { emitToAll }                     from "../socketService.js";
import logger                            from "../../utils/logger.js";

const buildCorrectionContext = (corrections) => {
  if (!corrections?.length) return "";
  return "\n\nPAST MISTAKES DO NOT REPEAT:\n" + corrections
    .map((c, i) =>
      `Example ${i + 1}:\n  Customer: "${c.customerMessage}"\n  Wrong: "${c.badReply}"\n  Correct: "${c.correction}"${c.feedback ? `\n  Why: "${c.feedback}"` : ""}`
    ).join("\n\n") + "\n";
};

export const generateReply = async (jid, message, isFirstMsg = false) => {
  try {
    emitToAll("log", { type: "info", text: `🧠 Processing: ${jid}` });
    await saveMessage(jid, "user", message);

    const [history, corrections] = await Promise.all([
      getHistory(jid),
      findSimilarCorrections(message),
    ]);

    const correctionContext = buildCorrectionContext(corrections);
    if (corrections.length > 0) logger.info(`💡 ${corrections.length} correction(s) injected`);

    const systemPrompt = await buildSystemPrompt(isFirstMsg);
    const messages = [
      { role: "system", content: systemPrompt + correctionContext },
      ...history.map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: message },
    ];

    const reply = await generateText(messages);
    if (!reply) return "Sorry, ma aba reply dina sakdina 🙏 Ali paxi try garnus!";

    await saveMessage(jid, "assistant", reply);
    return reply;
  } catch (err) {
    logger.error(`❌ generateReply: ${err.message}`);
    return "System error bhayo 😔 kripaya pachhi try garnus।";
  }
};

export const generateVisionReply = async (imageBase64, mimeType, prompt, extraContentBlocks = []) => {
  emitToAll("log", { type: "info", text: "👁️ Vision processing..." });

  const reply = await generateVision(imageBase64, mimeType, prompt, extraContentBlocks);
  if (!reply) {
    logger.error("❌ All vision providers failed");
    return "Image receive bhayo sir 😊 design hami check garera reply garxau!";
  }

  return reply;
};
