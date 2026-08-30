import { downloadAndSaveImage } from "../services/imageService.js";
import { bufferImage, bufferMessage } from "../services/messageBufferService.js";
import { shouldProcess } from "../services/automationManager.js";
import { normalizeJid } from "../utils/normalizeJid.js";
import logger from "../utils/logger.js";

export const handleIncomingImage = async (msg, sock, jid, senderName) => {
  const cleanJid = normalizeJid(jid);

  // Check automation
  if (!(await shouldProcess(cleanJid))) return;

  try {
    logger.info(`🖼️ Handling image from ${senderName} (${cleanJid})`);

    // Download + save only — analysis + reply happen later, combined
    // with any other buffered text/image chunks (see messageBufferService).
    const imageChunk = await downloadAndSaveImage(msg, sock, cleanJid, senderName);

    bufferImage(cleanJid, imageChunk);

  } catch (err) {
    logger.error(`imageController error for ${cleanJid}:`, err.message);

    // Download failed (expired media, decryption issue, etc.) — never
    // leave the customer with silence. Buffer their caption (or a
    // placeholder) as text so the normal flow still produces a reply.
    const caption = msg.message?.imageMessage?.caption?.trim();
    bufferMessage(
      cleanJid,
      caption
        ? `[Customer sent an image that could not be downloaded. Their caption: "${caption}"]`
        : `[Customer sent an image but it could not be downloaded — acknowledge it and politely ask them to resend the photo]`
    );
  }
};