import { Server } from "socket.io";
import logger from "../utils/logger.js";

/**
 * socketService.js
 * ----------------
 * Singleton Socket.io instance.
 * Used to emit realtime events to the frontend dashboard.
 *
 * Events emitted:
 *   "qr"           → { qr: "data:image/png..." }  QR code for scanning
 *   "connected"    → { message, timestamp }        WhatsApp connected
 *   "disconnected" → { message, code, timestamp }  Connection lost
 *   "status"       → { connected, automation }     Current status
 */

let _io = null;

// Initialize Socket.io with an HTTP server
export const initSocket = (httpServer) => {
  _io = new Server(httpServer, {
    cors: {
      origin: "*", // update to your frontend URL in production
      methods: ["GET", "POST"],
    },
  });

  _io.on("connection", (socket) => {
    logger.info(`🔌 Dashboard connected: ${socket.id}`);

    socket.on("disconnect", () => {
      logger.info(`🔌 Dashboard disconnected: ${socket.id}`);
    });
  });

  logger.info("✅ Socket.io initialized");
  return _io;
};

// Get Socket.io instance
export const getIO = () => {
  if (!_io) throw new Error("Socket.io not initialized — call initSocket first");
  return _io;
};

// Emit to all connected dashboard clients
export const emitToAll = (event, data) => {
  if (!_io) return;
  _io.emit(event, { ...data, timestamp: new Date().toISOString() });
  logger.info(`📡 Emitted: ${event}`);
};