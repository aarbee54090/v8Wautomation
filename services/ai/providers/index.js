import * as groq        from "./groq.js";
import * as openrouter  from "./openrouter.js";
import * as nvidia      from "./nvidia.js";
import * as tokenrouter from "./tokenrouter.js";
import * as cloudflare  from "./cloudflare.js";

const providers = { groq, openrouter, nvidia, tokenrouter, cloudflare };

export const getProvider = (name) => {
  const p = providers[name];
  if (!p) throw new Error(`Unknown provider: ${name}`);
  return p;
};
