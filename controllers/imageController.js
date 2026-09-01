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
    // Same guidance as the text-decrypt-failure note in baileysClient.js:
    // if OTHER real messages land in the same batch as this note, the
    // AI should ignore the note entirely rather than leading with an
    // unnecessary "couldn't read your message" when real content came
    // through fine.
    const caption = msg.message?.imageMessage?.caption?.trim();
    bufferMessage(
      cleanJid,
      caption
        ? `[SYSTEM NOTE: customer sent an image that could not be downloaded. Their caption: "${caption}" — respond to the caption normally. If there are ALSO other real customer messages in this same batch, respond to those too and don't dwell on the failed image.]`
        : `[SYSTEM NOTE: customer sent an image that could not be downloaded. If this note is the ONLY thing in this batch, briefly acknowledge it and ask them to resend the photo — one short message. If there are ALSO other real customer messages in this same batch, IGNORE this note entirely and just respond normally to those instead.]`
    );
  }
};