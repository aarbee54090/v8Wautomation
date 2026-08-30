/**
 * normalizeJid.js
 * ----------------
 * Keeps the full JID format required by Baileys for sending messages.
 * Examples:
 *   "19908929996@s.whatsapp.net"  → "19908929996@s.whatsapp.net"  (individual)
 *   "120363xxx@g.us"              → "120363xxx@g.us"               (group)
 *
 * ❌ DO NOT strip @s.whatsapp.net — Baileys needs the full JID to send messages.
 *
 * Previously only @s.whatsapp.net and @g.us were recognized as "already
 * suffixed" — anything else (e.g. a WhatsApp Channel/Newsletter JID
 * ending in @newsletter) fell through to the bare-number fallback and
 * got @s.whatsapp.net blindly appended on top of its real suffix,
 * producing a malformed double-suffix JID like
 * "...@newsletter@s.whatsapp.net" that WhatsApp naturally rejects.
 */

export const normalizeJid = (jid) => {
  if (!jid) return jid;

  // Already has ANY domain suffix — never double-append one.
  if (jid.includes("@")) return jid;

  // Bare number passed (fallback) — assume individual
  return `${jid}@s.whatsapp.net`;
};