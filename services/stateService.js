import ConversationState from "../models/conversationState.js";
import logger from "../utils/logger.js";

// Get current state (create NEW if first time)
export const getState = async (jid) => {
  let state = await ConversationState.findOne({ jid });
  if (!state) {
    state = await ConversationState.create({ jid, stage: "NEW" });
    logger.info(`🆕 New state created for ${jid}`);
  }
  return state;
};

// Update stage
export const updateStage = async (jid, newStage, reason = "") => {
  const state = await ConversationState.findOne({ jid });
  if (!state) return;
  const old = state.stage;
  state.stage = newStage;
  state.updatedAt = new Date();
  state.stageHistory.push({ stage: newStage, reason });
  await state.save();
  logger.info(`🔄 Stage: ${old} → ${newStage} | reason: ${reason}`);
  return state;
};

// Set which product customer is interested in
export const setInterestedProduct = async (jid, product) => {
  if (!product) return;
  await ConversationState.findOneAndUpdate(
    { jid },
    { interestedProduct: product, updatedAt: new Date() }
  );
  logger.info(`🏷️ Interested product set: ${product} for ${jid}`);
};

// Save any collected info (quantity, quality, color, size)
export const updateCollectedInfo = async (jid, fields = {}) => {
  if (Object.keys(fields).length === 0) return;
  const update = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value) update[`collectedInfo.${key}`] = value;
  }
  update.updatedAt = new Date();
  await ConversationState.findOneAndUpdate({ jid }, { $set: update });
};

// Store extracted image details while waiting on the customer's answer
// to "any changes/customization?" — stage should already be set to
// AWAITING_CUSTOMIZATION separately via updateStage().
export const setPendingImageAnalysis = async (jid, items) => {
  await ConversationState.findOneAndUpdate(
    { jid },
    { pendingImageAnalysis: items, pendingImageAnalysisAt: new Date(), updatedAt: new Date() },
    { upsert: true }
  );
};

// Clear pending customization state — called once answered, expired, or
// the customer said something unrelated instead.
export const clearPendingImageAnalysis = async (jid) => {
  await ConversationState.findOneAndUpdate(
    { jid },
    { pendingImageAnalysis: [], pendingImageAnalysisAt: null, updatedAt: new Date() }
  );
};