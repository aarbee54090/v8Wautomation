import "dotenv/config";
import cors from "cors";
import express from "express";
import { createServer } from "http";
import { connectDB } from "./config/db.js";
import startWhatsApp from "./whatsapp/baileysClient.js";
import { initSocket } from "./services/socketService.js";
import logger from "./utils/logger.js";

// ── Global crash prevention ─────────────────────────────────────────
// Without these, ANY unhandled rejection (e.g. a WhatsApp WebSocket
// dropping with close code 1006) crashes the entire Node process —
// taking down the API, dashboard, queue, and WhatsApp connection over
// what's usually a recoverable network blip. Log loudly, keep running.
process.on("unhandledRejection", (reason) => {
  logger.error(`❌ Unhandled rejection: ${reason?.stack || reason}`);
});
process.on("uncaughtException", (err) => {
  logger.error(`❌ Uncaught exception: ${err?.stack || err}`);
});

// Routes
import botRoutes from "./routes/botRoutes.js";
import correctionRoutes from "./routes/correctionRoutes.js";
import sessionRoutes from "./routes/sessionRoutes.js";
import productRoutes from "./routes/productRoutes.js";
import promptRoutes from "./routes/promptRoutes.js";
import systemRoutes from "./routes/systemRoutes.js";
import mediaRoutes from "./routes/mediaRoutes.js";
import actionWordRoutes from "./routes/actionWordRoutes.js";
import automationRoutes from "./routes/automationRoutes.js";
import conversationRoutes from "./routes/conversationRoutes.js";
import addonRoutes from "./routes/addonRoutes.js";
import pricingRoutes from "./routes/pricingRoutes.js";
import { initAllKeys } from "./services/ai/keyManager.js";
import { ensureLockedSections } from "./services/promptBootstrap.js";

const app = express();
const httpServer = createServer(app);
initAllKeys();
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));
app.use(cors({ origin: "*" }));

// Cheap health check — used by an external keep-alive pinger (e.g.
// UptimeRobot, free tier) hitting this every 5-10 min to prevent Render's
// free-tier instance from spinning down after 15 min of no inbound
// traffic. No DB calls, no heavy work — just confirms the process is alive.
app.get("/", (req, res) => res.status(200).send("OK"));
// app.use("/api/product-rules", productRuleRoutes);
app.use("/api/products", productRoutes);
app.use("/api/bot", botRoutes);
app.use("/api/corrections", correctionRoutes);
app.use("/api/session", sessionRoutes);
app.use("/api/prompt", promptRoutes);
app.use("/api/system", systemRoutes);
app.use("/api/media", mediaRoutes);
app.use("/api/action-words", actionWordRoutes);
app.use("/api/automation", automationRoutes);
app.use("/api/conversations", conversationRoutes);
app.use("/api/addons", addonRoutes);
app.use("/api/pricing", pricingRoutes);

async function startServer() {
  const PORT = process.env.PORT || 5000;

  // Bind the port FIRST, before any slower async setup (DB connect,
  // prompt sync, WhatsApp startup). Render's port scanner has a fairly
  // tight timeout — if it fires before the port is bound, it logs a
  // "no open ports detected" warning even though the app goes on to
  // start successfully moments later. Binding immediately means the
  // scanner finds it right away regardless of how long the rest of
  // startup takes.
  httpServer.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
  });

  try {
    await connectDB();
    await ensureLockedSections();
    initSocket(httpServer);
    startWhatsApp();
  } catch (error) {
    console.error("❌ Failed to start server:", error);
  }
}

startServer();