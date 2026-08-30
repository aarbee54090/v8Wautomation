import express from "express";
import logger, { getLogBuffer } from "../utils/logger.js";
import { emitToAll } from "../services/socketService.js";
import { getHealthSummary, getDetailedStatus } from "../services/ai/keyManager.js";
import { getRedisStatus } from "../config/redis.js";
import { getQueueStatus } from "../services/queueService.js";

const router = express.Router();

/**
 * systemRoutes.js
 * ---------------
 * POST /api/system/restart
 *
 * Restarts the ENTIRE backend process — not just the WhatsApp session
 * (that's /api/session/reset). This drops and re-establishes:
 *   - the Express/Socket.io server
 *   - the MongoDB connection
 *   - the Baileys/WhatsApp connection
 *   - every in-memory value (queues, rate limiters, dedup cache, etc.)
 *
 * How it works:
 *   The route responds immediately, notifies the dashboard via socket,
 *   then calls process.exit(0) after a short delay. This process does
 *   NOT restart itself — it relies on the host's process manager
 *   (Render's auto-restart-on-exit, PM2, Docker's restart policy, or
 *   nodemon in local dev) to bring it back up. That's intentional: a
 *   process manager gives you a clean, real restart with fresh memory,
 *   rather than trying to reset in-memory state by hand.
 *
 * If you're running this with plain `node server.js` and no process
 * manager, the exit will NOT auto-restart — you'd see the same effect
 * as manually stopping the server. Use `npm run dev` (nodemon) locally,
 * or make sure your host restarts on exit in production.
 */
router.post("/restart", async (req, res) => {
  logger.warn("🔁 Full system restart requested via API");

  emitToAll("system_restarting", {
    message: "Server is restarting — this may take a few seconds...",
  });

  res.json({
    success: true,
    message: "System restart initiated. The server will be back shortly.",
  });

  // Give the response + socket emit time to actually flush before exiting
  setTimeout(() => {
    logger.warn("🔁 Exiting process for restart now");
    process.exit(0);
  }, 1500);
});

/**
 * GET /api/system/keys
 * Which AI provider keys are healthy, in cooldown, or dead right now —
 * lets you see at a glance which model/key is actually working.
 */
router.get("/keys", (req, res) => {
  res.json({
    success: true,
    summary: getHealthSummary(),   // grouped by provider/type: available/cooldown/invalid counts
    detail: getDetailedStatus(),   // per-key breakdown: health score, error counts, last error
  });
});

/**
 * GET /api/system/redis
 * Which Redis tier (primary/secondary/tertiary) is currently handling
 * dedup/rate-limiting (REST) and queueing (BullMQ) right now, and
 * whether a fallback tier is in its 4-hour sticky window.
 */
router.get("/redis", (req, res) => {
  res.json({
    success: true,
    rest: getRedisStatus(),
    queue: getQueueStatus(),
  });
});

/**
 * GET /api/system/logs
 * Last ~300 backend log lines (info/warn/error/request), for a logs
 * panel on the frontend. Poll this endpoint to refresh — not live
 * streamed (an earlier version did that and caused a recursive
 * emit→log→emit loop, so it was removed).
 */
router.get("/logs", (req, res) => {
  res.json({ success: true, data: getLogBuffer() });
});

export default router;