import { setBotStatus } from "../config/botSettings.js";

export const toggleAutomation = async (req, res) => {
  const { phone, automation } = req.body;

  if (!phone) {
    return res.status(400).json({
      success: false,
      message: "phone is required",
    });
  }

  // ✅ Build JID directly from phone number — no contacts map needed
  // Strip any + or spaces, then append @s.whatsapp.net
  const cleanPhone = phone.toString().replace(/\D/g, "");
  const jid = `${cleanPhone}@s.whatsapp.net`;

  // automation comes as string "true"/"false" or boolean
  const automationBool = automation === true || automation === "true";

  try {
    await setBotStatus(jid, automationBool);

    res.json({
      success: true,
      phone: cleanPhone,
      jid,
      automation: automationBool,
      message: `Automation ${automationBool ? "enabled" : "disabled"} for ${cleanPhone}`,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
