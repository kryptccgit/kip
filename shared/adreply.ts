// Some gateways answer a used-up free allowance with an ordinary, successful reply that says to top up. To the router
// that looked like a good answer, so the thread stayed there and got the same words each time (a user, 2026-12-26).
// This tells such a notice from a model's own words. When in doubt it is an answer: a wrong yes would lose a real one.

/** Longer than this is no notice. */
export const NOTICE_MAX = 900;
/** The first of a reply that is held back. With none of the words below in it, it goes on. */
export const HOLD = 240;

const TOPIC = /abuse|top(?:ping)?[- ]?up|recharg|quota|allowance|\bcredits?\b|\bbalance\b|\b(?:rate|usage|daily|request|free|trial)[- ]limit|\blimit\b.{0,20}\b(?:reached|exceeded)|free (?:tier|calls?|requests?|usage|trial|plan)|subscri|upgrade|充值|额度|余额|配额|次数|限额|续费/i;
/** Paying or a used-up allowance comes up at all. */
const PAYING = /top(?:ping)?[- ]?up|\brecharg|(?:add|buy|purchase|get)\s+(?:some\s+|more\s+|additional\s+)?(?:credits?|funds|balance|quota)|upgrade\s+(?:your|to|now|for)\b|subscribe\s+(?:to|now|for)\b|充值|续费|升级|额度|余额|配额|(?:quota|allowance|credits?|balance|limit)\b[^.!?\n]{0,60}\b(?:exhausted|exceeded|reached|used up|insufficient|depleted|expired)|(?:exhausted|exceeded|reached|used up|insufficient|depleted|out of)\b[^.!?\n]{0,60}\b(?:quota|allowance|credits?|balance|limit)/i;
/** The reader is told to pay: a sentence that starts with it, or "please", "you can", "need to" before it. */
const PAY =
  /(?:^|[.!?:;,\n]\s*|\b(?:please|kindly|must|need to|have to|can|and|or)\s+)(?:top[- ]?up|recharge|(?:add|buy|purchase|get)\s+(?:some\s+|more\s+|additional\s+)?(?:credits?|funds|quota)|upgrade\s+(?:your\s+(?:plan|account|subscription|tier)|to\s+(?:an?\s+|the\s+|our\s+)?(?:paid|pro|premium|plus)\b)|subscribe\s+(?:to|now|for)\b)|充值|续费/i;
/** What an account has, never a bare "limit": a program has those too. */
const OWNED = '(?:quota|allowance|credits?|balance|(?:usage|daily|monthly|free|trial)[- ](?:\\w+[- ])?limits?|free (?:tier|calls?|requests?|usage|trial))';
const USED = '(?:exhausted|exceeded|reached|used up|insufficient|depleted|run out|ran out|not enough|too low|expired)';
const GONE = new RegExp(`${OWNED}\\b[^.!?\\n]{0,60}\\b${USED}|\\b(?:${USED}|used all|out of|unlock|hit)\\b[^.!?\\n]{0,60}\\b${OWNED}|(?:额度|余额|配额|次数|限额)[^。！\\n]{0,20}(?:不足|用完|用尽|已达|超出|超过|上限|耗尽)|(?:不足|用完|用尽|已达|超出|超过|耗尽|解锁)[^。！\\n]{0,20}(?:额度|余额|配额|次数|限额)`, 'i');
/** The reader's own allowance, with nothing about paying. */
const YOURS = new RegExp(`^\\W*(?:(?:sorry|hi|hello|error)\\W+)?(?:you(?:'ve|’ve| have)?\\s+(?:already\\s+)?(?:reached|exceeded|hit|used (?:up|all)|run out of)\\s+(?:of\\s+)?(?:your|the|today)\\b[^.!?\\n]{0,60}|your\\s+(?:free|daily|account|api|current)?[^.!?\\n]{0,12})\\b${OWNED}`, 'i');

/**
 * Seen word for word, so never doubted: AIHubMix to an account that never topped up (github.com/decolua/9router/issues/3602),
 * and Qiniu's expired plan (github.com/yetone/magpie/issues/3967).
 */
const KNOWN = /^\W*(?:sorry\W+)?(?:to prevent abuse of free resources\b|accounts that have not been recharged\b|your subscription has expired\.\s+API key status)/i;
export const knownNotice = (text: string): boolean => text.trim().length <= NOTICE_MAX && KNOWN.test(text);

/** Whether these words could be the start of one, so the rest is waited for. */
export const mayBeNotice = (head: string): boolean => head.length < HOLD || (head.length <= NOTICE_MAX && TOPIC.test(head));

/** The whole reply, and it called no tool. */
export function isNotice(text: string): boolean {
  // What it puts in quotes is a button or a message it talks about.
  const t = text.trim().replace(/"[^"\n]{1,80}"|“[^”\n]{1,80}”|`[^`\n]{1,80}`/g, '""');
  return t.length > 0 && text.trim().length <= NOTICE_MAX && !text.includes('```') && (KNOWN.test(t) || (PAY.test(t) && GONE.test(t)) || (YOURS.test(t) && GONE.test(t)));
}

/** The same, by its bare topic: "why does it fail with HTTP 402?" is answered with "add credits". Numbers alone are line numbers. */
const ASKS = /\b(?:http|status|error|code|response)[ :=,'\x22(-]{0,12}(?:402|429)\b|\b(?:402|429)\b[ :,(-]{0,4}(?:payment|too many|error|status|response)|payment required|too many requests|insufficient[_ ]quota|\b(?:billing|quotas?|credits|rate[- ]?limit(?:s|ed|ing)?|out of credit|(?:account|api|openai|openrouter) balance)\b/i;

/** The conversation is about such things itself (a shop, a billing page): there a model may well say them. `asked`: what the person and the tools said. */
export const aboutPaying = (asked: string): boolean => PAYING.test(asked) || ASKS.test(asked);

/** The same words with other numbers in them are the same notice. */
export const noticeKey = (text: string): string => text.toLowerCase().replace(/[\d:.,/-]+/g, '#').replace(/\s+/g, ' ').trim();
