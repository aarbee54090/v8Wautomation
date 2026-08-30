import fs from "fs";
import path from "path";
import logger from "../utils/logger.js";
import { emitToAll } from "./socketService.js";
import { clearAuth } from "./mongoAuthState.js";

/**
 * sessionManager.js
 * ------------------
 * Manages WhatsApp session lifecycle:
 *   - Track connection status
 *   - Reset session (delete auth + restart)
 *   - Expose status for REST API
 */

const AUTH_FOLDER = "./auth";

let _connectionStatus = "disconnected"; // "disconnected" | "connecting" | "connected"
let _restartFn = null; // reference to startWhatsApp function

// Register the restart function from baileysClient
export const registerRestartFn = (fn) => {
  _restartFn = fn;
};

// Update connection status + notify dashboard
export const setConnectionStatus = (status, extra = {}) => {
  _connectionStatus = status;
  emitToAll("connection_status", { status, ...extra });
  logger.info(`📶 Connection status: ${status}`);
};

// Get current status
export const getConnectionStatus = () => _connectionStatus;

/**
 * Reset session:
 *   1. Clear auth state from MongoDB (logs out WhatsApp)
 *   2. Delete legacy local auth folder, if present (pre-Mongo installs)
 *   3. Restart Baileys (generates fresh QR)
 */
export const resetSession = async () => {
  logger.info("🔄 Resetting WhatsApp session...");

  // 1. Clear Mongo-backed auth (creds + signal keys)
  await clearAuth();

  // 2. Delete legacy local auth folder, if it still exists
  if (fs.existsSync(AUTH_FOLDER)) {
    fs.rmSync(AUTH_FOLDER, { recursive: true, force: true });
    logger.info("🗑️ Local auth folder deleted");
  }

  // 3. Update status
  setConnectionStatus("disconnected", { message: "Session reset — scan QR to reconnect" });

  // 4. Restart Baileys after short delay
  if (_restartFn) {
    setTimeout(() => {
      logger.info("🚀 Restarting WhatsApp...");
      _restartFn();
    }, 2000);
  } else {
    logger.error("❌ No restart function registered");
    throw new Error("Restart function not registered");
  }
};