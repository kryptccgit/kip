// Reading a hosted server's model list: each service has its own shape, and two say no in a way that looks like yes.
import { canChat } from './agentTiers';

interface Row {
  id?: unknown;
  name?: unknown;
  type?: unknown;
  capabilities?: { completion_chat?: unknown } | unknown[];
}

/** Not for talking, by name: Google lists its picture, film, music and speech models with the others. */
const GOOGLE_OTHER = /imagen|(^|-)veo-|lyria|-tts\b|-image\b|-live\b|native-audio|(^|\/)aqa$|robotics|computer-use/i;

/**
 * The models that can hold a conversation. Google puts `models/` before each id, Together sends a bare list with a
 * `type`, Mistral says per model whether it chats.
 */
export function readModels(body: unknown, host: string): { listed: number; models: string[] } {
  const rows = (Array.isArray(body) ? body : ((body as { data?: unknown } | null)?.data ?? [])) as Row[];
  if (!Array.isArray(rows)) return { listed: 0, models: [] };
  const google = /(^|\.)googleapis\.com$/i.test(host);
  // By what it is not: a type nobody here has met ("code", "fine-tuned", "llm") stays in the list.
  const chats = (r: Row): boolean => {
    const says = r.capabilities && !Array.isArray(r.capabilities) ? r.capabilities.completion_chat : undefined;
    return typeof says === 'boolean' ? says : !/embed|image|audio|video|moderation|rerank|transcri|speech|tts|voice/i.test(String(r.type ?? ''));
  };
  const ids = rows.filter((r) => r && typeof r.id === 'string' && r.id && chats(r)).map((r) => (google ? String(r.id).replace(/^models\//, '') : String(r.id)));
  return { listed: rows.length, models: [...new Set(ids)].filter((id) => canChat(id) && !(google && GOOGLE_OTHER.test(id))).sort((a, b) => a.localeCompare(b)) };
}

/** The key was refused, said inside the answer: Z.ai as a 200 with `code: 401`, Google as a 400. */
export function saysNoKey(status: number, body: string): boolean {
  if (status === 400) return /api[ _-]?key/i.test(body) && /valid|expired|not found/i.test(body);
  if (status !== 200) return false;
  try {
    const j = JSON.parse(body) as { success?: unknown; code?: unknown };
    return !Array.isArray(j) && j?.success === false && Number(j.code) === 401;
  } catch {
    return false;
  }
}
