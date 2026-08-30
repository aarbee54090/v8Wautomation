import ChatMemory from "../models/chatMemory.js";

// get history
export const getHistory = async (jid) => {
  const data = await ChatMemory.findOne({ jid });
  return data?.messages || [];
};

// save message
export const saveMessage = async (jid, role, content) => {
  let chat = await ChatMemory.findOne({ jid });

  if (!chat) {
    chat = new ChatMemory({ jid, messages: [] });
  }

  chat.messages.push({ role, content });

  // keep only last 10 messages
  if (chat.messages.length > 55) {
    chat.messages = chat.messages.slice(-55);
  }

  await chat.save();
};