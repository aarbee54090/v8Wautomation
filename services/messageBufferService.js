import { addToQueue } from "./queueService.js";
import logger from "../utils/logger.js";

/**
 * messageBufferService.js
 * -----------------------
 * Collects rapid chunks (text AND/OR image) from the same user, waits
 * DEBOUNCE_MS after the last chunk, then flushes everything combined as
 * ONE job into BullMQ — so processService can build one context and make
 * a single AI call instead of racing separate replies per chunk.
 *
 * Chunk shape:
 *   { type: "text",  text }
 *   { type: "image", imageId, base64, mimeType, caption }
 */

const buffers = {};
const DEBOUNCE_MS = 15000; // reset on every new chunk
const MAX_WAIT_MS = 20000; // hard cap even if chunks keep arriving

const ensureBuffer = (jid) => {
  if (!buffers[jid]) {
    buffers[jid] = {
      chunks: [],
      debounceTimer: null,
      maxTimer: setTimeout(() => flushBuffer(jid), MAX_WAIT_MS),
      isFlushing: false,
    };
  }
  return buffers[jid];
};

const pushChunk = (jid, chunk) => {
  const buffer = ensureBuffer(jid);
  buffer.chunks.push(chunk);

  // Reset debounce timer on every new chunk (text or image)
  clearTimeout(buffer.debounceTimer);
  buffer.debounceTimer = setTimeout(() => flushBuffer(jid), DEBOUNCE_MS);
};

export const bufferMessage = (jid, text) => {
  pushChunk(jid, { type: "text", text });
};

export const bufferImage = (jid, { imageId, base64, mimeType, caption }) => {
  pushChunk(jid, { type: "image", imageId, base64, mimeType, caption });
};

const flushBuffer = async (jid) => {
  const buffer = buffers[jid];
  if (!buffer || buffer.chunks.length === 0) return;
  if (buffer.isFlushing) return;

  // Snapshot and clear atomically
  const chunksToProcess = [...buffer.chunks];
  buffer.chunks = [];
  buffer.isFlushing = true;

  clearTimeout(buffer.debounceTimer);
  clearTimeout(buffer.maxTimer);

  try {
    // Push combined text+image chunks as ONE job into BullMQ
    await addToQueue(jid, chunksToProcess);
  } catch (err) {
    logger.error(`[BufferService] Queue error for ${jid}:`, err.message);
  } finally {
    if (buffers[jid]?.chunks.length === 0) {
      delete buffers[jid];
    } else {
      buffers[jid].isFlushing = false;
    }
  }
};
