import mongoose from "mongoose";
import logger from "../utils/logger.js";

export const connectDB = async () => {
  const uri = process.env.MONGO_URI;

  // Connection options
  const options = {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
    family: 4, // ✅ force IPv4 — fixes Nepal ISP SRV DNS blocking
  };

  // Strategy 1: Try with original URI
  try {
    await mongoose.connect(uri, options);
    console.log("✅ MongoDB Connected");
    return;
  } catch (err) {
    logger.warn(`⚠️ Strategy 1 failed: ${err.message}`);
  }

  // Strategy 2: If mongodb+srv:// fails → try converting to direct connection
  if (uri.includes("mongodb+srv://")) {
    try {
      // Extract credentials and host from SRV URI
      const directUri = uri
        .replace("mongodb+srv://", "mongodb://")
        .replace(".mongodb.net/", ".mongodb.net:27017/") +
        (uri.includes("?") ? "&" : "?") +
        "authSource=admin&directConnection=false";

      logger.warn(`⚠️ Trying direct connection...`);
      await mongoose.connect(directUri, { ...options, family: 4 });
      console.log("✅ MongoDB Connected (direct)");
      return;
    } catch (err) {
      logger.warn(`⚠️ Strategy 2 failed: ${err.message}`);
    }
  }

  // Strategy 3: Local MongoDB fallback
  if (uri !== "mongodb://127.0.0.1:27017/whatsapp-bot") {
    try {
      logger.warn(`⚠️ Trying local MongoDB fallback...`);
      await mongoose.connect("mongodb://127.0.0.1:27017/whatsapp-bot", options);
      console.log("✅ MongoDB Connected (local fallback)");
      return;
    } catch (err) {
      logger.warn(`⚠️ Local fallback failed: ${err.message}`);
    }
  }

  // All strategies failed
  logger.error("❌ All MongoDB connection strategies failed");
  logger.error("Solutions:");
  logger.error("  1. Run: net start MongoDB (local)");
  logger.error("  2. Check Atlas IP whitelist (0.0.0.0/0)");
  logger.error("  3. Check MONGO_URI in .env");
  process.exit(1);
};