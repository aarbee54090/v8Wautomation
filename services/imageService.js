import ImageMessage from "../models/ImageMessage.js";
import logger from "../utils/logger.js";
import { downloadMediaMessage } from "@whiskeysockets/baileys";

/**
 * imageService.js
 * ---------------
 * Download + persist only. No AI call here — the image is handed to the
 * message buffer and analyzed later, together with any text chunks, in
 * a single combined AI call (see processService.js / ruleEngine.js).
 */

const downloadImage = async (msg, sock) => {
  try {
    return await downloadMediaMessage(
      msg,
      "buffer",
      {},
      { logger, reuploadRequest: sock.updateMediaMessage }
    );
  } catch (err) {
    // One retry — media download failures are often transient (expired
    // URL, session hiccup). Asking WhatsApp to re-upload the media
    // frequently resolves it on the second attempt.
    logger.warn(`⚠️ Image download failed, retrying once: ${err.message}`);
    return await downloadMediaMessage(
      msg,
      "buffer",
      {},
      { logger, reuploadRequest: sock.updateMediaMessage }
    );
  }
};

// ── Download from WhatsApp + save to MongoDB — returns chunk data ─────
export const downloadAndSaveImage = async (msg, sock, jid, senderName) => {
  logger.info(`🖼️ Image received from ${jid}`);

  const buffer = await downloadImage(msg, sock);
  const mimeType = msg.message?.imageMessage?.mimetype || "image/jpeg";
  const caption = msg.message?.imageMessage?.caption || null;
  const base64 = buffer.toString("base64");

  const saved = await ImageMessage.create({
    jid,
    senderName,
    imageBase64: base64,
    mimeType,
    caption,
  });

  logger.info(`💾 Image saved to MongoDB | id: ${saved._id}`);

  return { imageId: saved._id, base64, mimeType, caption };
};