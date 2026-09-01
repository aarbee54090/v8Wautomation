import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
} from "@whiskeysockets/baileys";
import qrcode from "qrcode-terminal";
import QRCode from "qrcode";
import { useMongoAuthState } from "../services/mongoAuthState.js";  // ← changed
import { registerSock, getSock } from "../services/whatsappService.js";
import { handleIncomingMessage } from "../controllers/messageController.js";
import { handleIncomingImage } from "../controllers/imageController.js";
import { isDuplicate } from "../services/dedupService.js";
import { isAllowed, isWithinCharLimit } from "../services/rateLimiter.js";
import UnresolvedMessage from "../models/UnresolvedMessage.js";
import { resolveSenderJid } from "./jidResolver.js";
import { setConnectionStatus, registerRestartFn } from "../services/sessionManager.js";
import { emitToAll } from "../services/socketService.js";
import logger from "../utils/logger.js";
import pino from "pino";

let isRestarting = false;
let currentSock = null; // tracks the live socket so it can be torn down before a reconnect creates a new one

async function startWhatsApp() {
  registerRestartFn(startWhatsApp);

  // ── Tear down any previous socket before creating a new one ────────
  // Without this, every reconnect left the OLD socket's listeners
  // attached and its connection technically still alive — meaning
  // multiple live sockets ended up using the same session credentials
  // at once. WhatsApp detects that as a conflicting duplicate
  // connection (close code 440) and kicks one off, which triggered
  // another reconnect, cascading into a tightening loop.
  if (currentSock) {
    try {
      currentSock.ev.removeAllListeners();
      currentSock.end(new Error("Reconnecting — replacing previous socket"));
    } catch (err) {
      logger.warn(`Error cleaning up previous socket: ${err.message}`);
    }
    currentSock = null;
  }

  // ── MongoDB auth state (survives Render restarts) ─────────────────
  const { state, saveCreds, clearAuth } = await useMongoAuthState(); // ← changed

  const { version } = await fetchLatestBaileysVersion();
  logger.info(`Using WA version: ${version.join(".")}`);
  setConnectionStatus("connecting");

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" })),
    },
    browser: ["Ubuntu", "Chrome", "120.0.0"],
    printQRInTerminal: false,
    syncFullHistory: false,
    markOnlineOnConnect: false,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    keepAliveIntervalMs: 25000,
    logger: pino({ level: "silent" }),
    generateHighQualityLinkPreview: false,
    getMessage: async () => undefined,
  });

  registerSock(sock);
  currentSock = sock;
  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, qr, lastDisconnect } = update;

    if (qr) {
      console.clear();
      logger.info("📲 Scan QR code:");
      qrcode.generate(qr, { small: true });
      try {
        const qrImage = await QRCode.toDataURL(qr);
        emitToAll("qr", { qr: qrImage });
      } catch (err) {
        logger.error("QR error:", err.message);
      }
    }

    if (connection === "open") {
      logger.info("✅ WhatsApp connected!");
      isRestarting = false;
      setConnectionStatus("connected");
      emitToAll("connected", { message: "WhatsApp connected ✅" });
    }

    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = code !== DisconnectReason.loggedOut;
      logger.warn(`Connection closed. Code: ${code}`);
      setConnectionStatus("disconnected", { code });
      emitToAll("disconnected", { code });

      if (shouldReconnect && !isRestarting) {
        isRestarting = true;
        const delay = code === 408 ? 5000 : code === 405 ? 30000 : 15000;
        logger.info(`Reconnecting in ${delay / 1000}s`);
        // Don't reset isRestarting here — it stays true until the new
        // connection actually opens (see the "open" handler above) or
        // a fresh close event legitimately needs to schedule another
        // reconnect. Resetting it before startWhatsApp() even runs let
        // a stray close event on the OLD (not-yet-torn-down) socket
        // trigger a second, overlapping reconnect.
        setTimeout(() => { startWhatsApp(); }, delay);

      } else if (code === DisconnectReason.loggedOut) {
        // ── Auto clear auth + restart so QR appears on dashboard ──
        logger.warn("🔒 Logged out — clearing auth and restarting...");
        await clearAuth();                    // ← new: wipe MongoDB auth
        emitToAll("disconnected", { code, reason: "logged_out" });
        setTimeout(() => {
          isRestarting = false;
          startWhatsApp();                    // ← new: auto restart → new QR
        }, 3000);
      }
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;

    for (const msg of messages) {
      try {
        if (msg.key.fromMe) continue;
        if (!msg.key.remoteJid) continue;
        if (msg.key.remoteJid === "status@broadcast") continue;
        // WhatsApp Channel/Newsletter updates — one-way broadcast feeds,
        // not a conversation. Processing these as if they were a
        // customer chat is what produced the malformed
        // "...@newsletter@s.whatsapp.net" JID and the failed sends
        // that followed.
        if (msg.key.remoteJid.endsWith("@newsletter")) continue;

        const messageId = msg.key.id;

        // ── Resolve sender JID (handles @lid) ──────────────────────
        const resolution = await resolveSenderJid(msg, sock);

        if (!resolution.resolved) {
          // Dedup BEFORE saving — using the lidJid as a stable scoping
          // key since there's no real jid yet, so a redelivered copy
          // of the same unresolved message doesn't create duplicate
          // UnresolvedMessage records.
          if (await isDuplicate(resolution.originalJid, messageId)) continue;

          try {
            const rawText =
              msg.message?.conversation ||
              msg.message?.extendedTextMessage?.text ||
              msg.message?.imageMessage?.caption ||
              msg.message?.videoMessage?.caption || "";

            const messageType = msg.message?.imageMessage
              ? "image"
              : msg.message?.videoMessage
              ? "video"
              : msg.message?.conversation || msg.message?.extendedTextMessage
              ? "text"
              : "other";

            await UnresolvedMessage.create({
              lidJid: resolution.originalJid,
              messageId,
              senderName: msg.pushName || "Unknown",
              messageText: rawText,
              messageType,
              resolutionAttempts: resolution.attempts,
              resolutionStatus: "unresolved",
            });
            logger.info(`[LID] Saved message ${messageId} to UnresolvedMessage`);
          } catch (err) {
            logger.error("Failed to log unresolved @lid message:", err.message);
          }
          continue; // stop only this message — the loop continues normally
        }

        const jid = resolution.resolvedJid;
        const senderName = msg.pushName || jid.replace("@s.whatsapp.net", "");

        // ── Deduplication ─────────────────────────────────────────
        if (await isDuplicate(jid, messageId)) continue;

        // ── Rate limit ────────────────────────────────────────────
        if (!await isAllowed(jid)) continue;

        // ── Failed-decryption stub ─────────────────────────────────
        // Baileys still emits a messages.upsert event when it couldn't
        // decrypt a message (classically: the very first message on a
        // freshly (re)negotiated session) — but as a content-less stub
        // (messageStubType: 2, no msg.message at all), not real
        // content. This previously fell straight through to "empty
        // text" and was silently dropped — the actual, confirmed cause
        // of "the bot doesn't reply to the first message." The original
        // content is genuinely unrecoverable (the plaintext never
        // reached Baileys), but the customer can at least be told
        // instead of getting total silence.
        if (msg.messageStubType === 2 && !msg.message) {
          logger.warn(`⚠️ Message from ${senderName} (${jid}) failed to decrypt (session not yet valid) — notifying customer`);
          handleIncomingMessage(
            jid,
            "[SYSTEM NOTE: one of the customer's messages could not be received due to a temporary WhatsApp connection issue. If this note is the ONLY thing in this batch, reply with just a brief apology and ask them to resend — one short message, nothing else. If there are ALSO other real customer messages in this same batch, IGNORE this note entirely and just respond normally to those — do not mention a failed or unreceived message at all in that case, since enough came through to answer.]",
            senderName
          ).catch((err) => logger.error("Error handling decrypt-failure stub:", err));
          continue;
        }

        // ── Detect message type ───────────────────────────────────
        // Only a message that ACTUALLY carries image data can be
        // downloaded. A reply that merely QUOTES an earlier image is a
        // text message — treating it as an image made the download fail
        // ("Cannot derive from empty media key") AND skipped the
        // customer's real text entirely, so they got no reply at all.
        const isImage = !!msg.message?.imageMessage;

        if (isImage) {
          logger.info(`🖼️ Image received from ${senderName} (${jid})`);
          handleIncomingImage(msg, sock, jid, senderName).catch(
            (err) => logger.error("Image handling error:", err.message)
          );
          continue;
        }

        // ── TEXT MESSAGE ──────────────────────────────────────────
        const messageText =
          msg.message?.conversation ||
          msg.message?.extendedTextMessage?.text ||
          msg.message?.imageMessage?.caption ||
          msg.message?.videoMessage?.caption || "";

        if (!messageText.trim()) continue;
        if (!isWithinCharLimit(messageText)) continue;

        logger.info(`📥 ${senderName} (${jid}): ${messageText.trim()}`);

        handleIncomingMessage(jid, messageText.trim(), senderName).catch(
          (err) => logger.error("Error in handleIncomingMessage:", err)
        );

      } catch (err) {
        logger.error("Error processing message:", err.message);
      }
    }
  });
}

export default startWhatsApp;