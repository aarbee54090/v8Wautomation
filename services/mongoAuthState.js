import { initAuthCreds, BufferJSON, proto } from "@whiskeysockets/baileys";
import { AuthCreds, AuthKey } from "../models/AuthState.js";
import logger from "../utils/logger.js";

/**
 * mongoAuthState.js
 * -----------------
 * Drop-in replacement for useMultiFileAuthState("auth").
 * Stores all Baileys auth data in MongoDB instead of local files.
 *
 * Survives:
 *   ✅ Render restarts
 *   ✅ Server crashes
 *   ✅ Redeployments
 *   ✅ Memory wipes
 *
 * Usage (in baileysClient.js):
 *   import { useMongoAuthState } from "../services/mongoAuthState.js";
 *   const { state, saveCreds, clearAuth } = await useMongoAuthState();
 *
 * Reliability note: reads/writes here previously caught and swallowed
 * any MongoDB error, just logging it — meaning Baileys was falsely told
 * "yes, that session update was saved/loaded" even when it genuinely
 * wasn't (a transient connection blip, for example). The next time that
 * session was needed, Baileys read stale (or missing) key data and
 * tried to decrypt with an out-of-date ratchet state — a real,
 * concrete contributing cause of "Bad MAC" session errors, separate
 * from Baileys' own normal Signal-protocol churn. Every operation here
 * now retries once, and if it fails again, actually throws — so
 * Baileys (and the global crash-prevention handlers already in
 * server.js) know persistence genuinely failed instead of silently
 * carrying on with stale state.
 */

// Retries an operation once before letting a second failure propagate
// for real — most MongoDB write/read hiccups are transient.
const withRetry = async (fn, label) => {
  try {
    return await fn();
  } catch (err) {
    logger.warn(`⚠️ ${label} failed, retrying once: ${err.message}`);
    return await fn(); // if this also fails, let it throw
  }
};

// ── Clear all auth data (on logout / manual reset) ────────────────────
// Standalone export so callers (e.g. sessionManager) can wipe Mongo auth
// without spinning up a full useMongoAuthState() session first.
export const clearAuth = async () => {
  try {
    await AuthCreds.deleteMany({});
    await AuthKey.deleteMany({});
    logger.info("🗑️ Auth state cleared from MongoDB");
  } catch (err) {
    logger.error(`❌ Failed to clear auth: ${err.message}`);
    throw err;
  }
};

export const useMongoAuthState = async () => {

  // ── Load or initialize credentials ───────────────────────────────
  const loadCreds = async () => {
    try {
      const doc = await withRetry(
        () => AuthCreds.findById("creds").lean(),
        "Load creds"
      );
      if (doc?.data) {
        return JSON.parse(JSON.stringify(doc.data), BufferJSON.reviver);
      }
    } catch (err) {
      // A genuine, twice-failed load is different from "no creds exist
      // yet" (first run) — but either way, falling back to fresh creds
      // here is the same behavior as before. Logged loudly so a real
      // persistence outage isn't mistaken for a first run.
      logger.error(`❌ Could not load creds after retry, starting fresh: ${err.message}`);
    }
    return initAuthCreds();
  };

  // ── Save credentials ──────────────────────────────────────────────
  const saveCreds = async () => {
    await withRetry(async () => {
      const data = JSON.parse(JSON.stringify(state.creds, BufferJSON.replacer));
      await AuthCreds.findByIdAndUpdate(
        "creds",
        { data },
        { upsert: true, new: true }
      );
    }, "Save creds");
  };

  // ── Signal key store ──────────────────────────────────────────────
  const keys = {

    get: async (type, ids) => {
      const result = {};

      const docs = await withRetry(
        () => AuthKey.find({ _id: { $in: ids.map((id) => `${type}:${id}`) } }).lean(),
        "Key get"
      );

      for (const doc of docs) {
        let val = JSON.parse(JSON.stringify(doc.data), BufferJSON.reviver);

        // Baileys expects proto.Message for msg-key type
        if (type === "app-state-sync-key" && val) {
          val = proto.Message.AppStateSyncKeyData.fromObject(val);
        }

        result[doc.keyId] = val;
      }

      return result;
    },

    set: async (data) => {
      const ops = [];

      for (const [type, typeData] of Object.entries(data)) {
        if (!typeData) continue;
        for (const [id, value] of Object.entries(typeData)) {
          if (value) {
            ops.push({
              updateOne: {
                filter: { _id: `${type}:${id}` },
                update: {
                  $set: {
                    type,
                    keyId: id,
                    data: JSON.parse(
                      JSON.stringify(value, BufferJSON.replacer)
                    ),
                  },
                },
                upsert: true,
              },
            });
          } else {
            // null value = delete this key
            ops.push({
              deleteOne: { filter: { _id: `${type}:${id}` } },
            });
          }
        }
      }

      if (ops.length === 0) return;

      await withRetry(
        () => AuthKey.bulkWrite(ops, { ordered: false }),
        "Key set"
      );
    },
  };

  // ── Load initial state ────────────────────────────────────────────
  const creds = await loadCreds();
  const state = { creds, keys };

  logger.info("✅ MongoDB auth state loaded");

  return { state, saveCreds, clearAuth };
};