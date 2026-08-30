import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { processBufferedMessages } from "./processService.js";
import logger from "../utils/logger.js";

/**
 * queueService.js — multi-tier Redis accounts (primary + fallbacks)
 * -----------------------------------------------------------------------
 * BullMQ needs a native ioredis connection (not REST). One independent
 * Queue+Worker pair runs per configured Upstash account — if a tier's
 * account fails, addToQueue() cascades to the next tier automatically,
 * and that tier's own worker picks the job up. All workers call the
 * exact same processBufferedMessages(), so behavior is identical no
 * matter which tier a job lands on — this is purely extra headroom +
 * resilience, not a change to conversation logic.
 *
 * Quota circuit-breaker: if a worker's connection hits Upstash's
 * "max requests limit exceeded" error, ioredis would otherwise retry
 * instantly forever — each failed retry is itself another request
 * against an account that's already over quota, working against its
 * own recovery. Instead, that worker is paused immediately, a health
 * check pings the connection every 4 hours, and it auto-resumes the
 * moment the account recovers — no manual restart needed.
 *
 * .env required:
 *   UPSTASH_REDIS_TLS_URL   (primary, required)
 *   UPSTASH_REDIS_TLS_URL_2 (secondary, optional)
 *   UPSTASH_REDIS_TLS_URL_3 (tertiary, optional)
 *
 * Get any of these from: Upstash Dashboard → your DB → "Connect" tab → ioredis section
 */

if (!process.env.UPSTASH_REDIS_TLS_URL) {
  throw new Error("❌ UPSTASH_REDIS_TLS_URL missing in .env — needed for BullMQ");
}

const QUEUE_NAME = "whatsapp-messages";
const CONCURRENCY = 3;
const HEALTH_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours minimum before rechecking a paused account
const ERROR_LOG_THROTTLE_MS = 60000;    // only log the SAME repeating error once per minute

const isQuotaError = (err) => /max requests limit exceeded/i.test(err?.message || "");

const makeConnection = (url) =>
  new Redis(url, {
    maxRetriesPerRequest: null, // required by BullMQ
    enableReadyCheck: false,
    // Back off between reconnect attempts instead of retrying instantly —
    // each instant retry against a quota-exhausted account is itself
    // another request working against its own recovery.
    retryStrategy: (times) => Math.min(times * 500, 10000),
  });

const jobOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 2000 },
  removeOnComplete: 100,
  removeOnFail: 200,
};

const jobHandler = async (job) => {
  // If a previous attempt already sent a reply (then failed on some
  // LATER step, e.g. a DB update, triggering a retry), don't send a
  // second — possibly different — reply for the same job.
  if (job.data.replySent) {
    logger.info(`⏭️ Job ${job.id} already sent a reply on a prior attempt — skipping duplicate retry`);
    return;
  }

  const { jid, messages } = job.data;
  logger.info(`⚙️ Worker processing job ${job.id} for ${jid}`);
  await processBufferedMessages(jid, messages, job);
};

// Tracks live paused/active state per tier — read by getQueueStatus()
// to power the System Panel's Redis status card.
const statusByLabel = {};

const attachWorkerHandlers = (worker, label, connection) => {
  statusByLabel[label] = { paused: false };

  worker.on("completed", (job) => logger.info(`✅ [${label}] Job ${job.id} completed`));

  worker.on("failed", async (job, err) => {
    logger.error(`❌ [${label}] Job ${job?.id} failed (attempt ${job?.attemptsMade}/${job?.opts?.attempts}): ${err.message}`);

    const retriesExhausted = job && job.attemptsMade >= (job.opts?.attempts || 1);
    if (retriesExhausted && job?.data?.jid) {
      try {
        const { sendMessage } = await import("./whatsappService.js");
        await sendMessage(
          job.data.jid,
          "Sorry, hamro system ma ali samasya bhayo 🙏 Kripaya फेरि message pathaunuhos, hami turuntai herchhau!"
        );
      } catch (notifyErr) {
        logger.error(`❌ [${label}] Could not send failure notice to ${job.data.jid}: ${notifyErr.message}`);
      }
    }
  });

  let isPausedForQuota = false;
  let healthCheckTimer = null;
  let lastQuotaLogAt = 0;

  worker.on("error", (err) => {
    if (isQuotaError(err)) {
      const now = Date.now();
      if (now - lastQuotaLogAt > ERROR_LOG_THROTTLE_MS) {
        logger.error(`❌ [${label}] Redis quota exceeded — pausing this worker until it recovers`);
        lastQuotaLogAt = now;
      }

      if (!isPausedForQuota) {
        isPausedForQuota = true;
        statusByLabel[label].paused = true;
        worker.pause().catch(() => {});

        healthCheckTimer = setInterval(async () => {
          try {
            await connection.ping();
            clearInterval(healthCheckTimer);
            healthCheckTimer = null;
            isPausedForQuota = false;
            statusByLabel[label].paused = false;
            await worker.resume();
            logger.info(`✅ [${label}] Redis account recovered — worker resumed`);
          } catch {
            // Still down — next interval will check again
          }
        }, HEALTH_CHECK_INTERVAL_MS);
      }
      return;
    }

    logger.error(`❌ [${label}] Worker error: ${err.message}`);
  });
};

// ── Build one Queue+Worker pair per configured tier ────────────────────
const TIER_CONFIG = [
  { label: "primary",   url: process.env.UPSTASH_REDIS_TLS_URL },
  { label: "secondary", url: process.env.UPSTASH_REDIS_TLS_URL_2 },
  { label: "tertiary",  url: process.env.UPSTASH_REDIS_TLS_URL_3 },
].filter((tier) => !!tier.url);

const tiers = TIER_CONFIG.map(({ label, url }) => {
  const connection = makeConnection(url);

  const queue = new Queue(QUEUE_NAME, {
    connection,
    defaultJobOptions: jobOptions,
  });

  const worker = new Worker(QUEUE_NAME, jobHandler, {
    connection,
    concurrency: CONCURRENCY,
  });
  attachWorkerHandlers(worker, label, connection);

  return { label, queue };
});

logger.info(`🚀 BullMQ workers started (${tiers.length} tier${tiers.length > 1 ? "s" : ""}: ${tiers.map((t) => t.label).join(", ")})`);

// Kept for any old default-import call sites — points at the primary tier's queue.
export const messageQueue = tiers[0].queue;

// Exposes current per-tier paused/active state — powers the System
// Panel's Redis status card.
export const getQueueStatus = () =>
  tiers.map(({ label }) => ({
    label,
    paused: statusByLabel[label]?.paused ?? false,
  }));

// ── Add job to queue — tries each tier in order, first success wins ────
export const addToQueue = async (jid, messages) => {
  const jobId = `${jid}-${Date.now()}`;

  let lastErr;
  for (let i = 0; i < tiers.length; i++) {
    const { label, queue } = tiers[i];
    try {
      await queue.add("process-message", { jid, messages }, { jobId });
      logger.info(`📥 Job queued (${label}) for ${jid} | ${messages.length} message(s)`);
      return;
    } catch (err) {
      lastErr = err;
      const hasMore = i < tiers.length - 1;
      logger.warn(`⚠️ ${label} queue failed: ${err.message}${hasMore ? " — trying next tier" : ""}`);
    }
  }

  throw lastErr;
};

export default tiers[0].queue;