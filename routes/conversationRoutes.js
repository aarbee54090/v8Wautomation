import express from "express";
import ChatMemory from "../models/chatMemory.js";
import ConversationState from "../models/conversationState.js";
import ChatAutomation from "../models/ChatAutomation.js";
import ImageMessage from "../models/ImageMessage.js";
import { sendMessage } from "../services/whatsappService.js";
import { getNumberAutomation, setNumberAutomation, clearAutomationCache } from "../services/automationManager.js";
import { normalizeJid } from "../utils/normalizeJid.js";
import logger from "../utils/logger.js";

const router = express.Router();

/**
 * conversationRoutes.js
 * ----------------------
 * Backs the Conversations dashboard page: list every customer chat,
 * view/send messages, toggle per-chat automation, and permanently
 * delete a customer's data (chat history, state, automation override,
 * image records) on request.
 */

// GET /api/conversations — list every chat with a preview + status
router.get("/", async (req, res) => {
  try {
    const chats = await ChatMemory.find().sort({ updatedAt: -1 }).lean();

    const data = await Promise.all(
      chats.map(async (chat) => {
        const lastMsg = chat.messages?.[chat.messages.length - 1] || null;
        const [state, automationEnabled] = await Promise.all([
          ConversationState.findOne({ jid: chat.jid }).lean(),
          getNumberAutomation(chat.jid),
        ]);

        return {
          jid: chat.jid,
          lastMessage: lastMsg?.content || "",
          lastMessageRole: lastMsg?.role || null,
          lastMessageAt: lastMsg?.createdAt || chat.updatedAt,
          messageCount: chat.messages?.length || 0,
          stage: state?.stage || "NEW",
          automationEnabled,
        };
      })
    );

    data.sort((a, b) => new Date(b.lastMessageAt) - new Date(a.lastMessageAt));

    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/conversations/:jid — full message history + state for one chat
router.get("/:jid", async (req, res) => {
  try {
    const jid = normalizeJid(req.params.jid);
    const [chat, state, automationEnabled] = await Promise.all([
      ChatMemory.findOne({ jid }).lean(),
      ConversationState.findOne({ jid }).lean(),
      getNumberAutomation(jid),
    ]);

    if (!chat) return res.status(404).json({ success: false, message: "No conversation found for this number" });

    res.json({
      success: true,
      data: {
        jid,
        messages: chat.messages || [],
        stage: state?.stage || "NEW",
        interestedProduct: state?.interestedProduct || null,
        collectedInfo: state?.collectedInfo || {},
        automationEnabled,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/conversations/:jid/send — manual reply sent by the shop, from the dashboard
// Body: { text }
router.post("/:jid/send", async (req, res) => {
  try {
    const jid = normalizeJid(req.params.jid);
    const { text } = req.body;
    if (!text || !text.trim()) {
      return res.status(400).json({ success: false, message: "text is required" });
    }

    await sendMessage(jid, text.trim());

    // Record it in chat history same as an AI reply, so the thread stays complete
    let chat = await ChatMemory.findOne({ jid });
    if (!chat) chat = new ChatMemory({ jid, messages: [] });
    chat.messages.push({ role: "assistant", content: text.trim() });
    if (chat.messages.length > 55) chat.messages = chat.messages.slice(-55);
    await chat.save();

    res.json({ success: true, message: "Sent" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PATCH /api/conversations/:jid/automation/toggle — per-chat automation on/off
router.patch("/:jid/automation/toggle", async (req, res) => {
  try {
    const jid = normalizeJid(req.params.jid);
    const current = await getNumberAutomation(jid);
    const doc = await setNumberAutomation(jid, !current);
    res.json({ success: true, jid, automationEnabled: doc.automationEnabled });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/conversations/:jid — permanently delete ALL data for this customer
// Wipes: chat history, conversation state, automation override, image records.
router.delete("/:jid", async (req, res) => {
  try {
    const jid = normalizeJid(req.params.jid);

    const [chatResult, stateResult, automationResult, imagesResult] = await Promise.all([
      ChatMemory.deleteOne({ jid }),
      ConversationState.deleteOne({ jid }),
      ChatAutomation.deleteOne({ jid }),
      ImageMessage.deleteMany({ jid }),
    ]);

    clearAutomationCache(jid);

    logger.info(`🗑️ Deleted all data for ${jid}`);

    res.json({
      success: true,
      message: "Customer data permanently deleted",
      deleted: {
        chatMemory: chatResult.deletedCount > 0,
        conversationState: stateResult.deletedCount > 0,
        automationOverride: automationResult.deletedCount > 0,
        images: imagesResult.deletedCount,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
