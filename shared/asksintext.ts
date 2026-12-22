/**
 * A prompt that tells an agent to ask for a yes in words. In the default mode the app asks for each change with buttons
 * (in the thread, the island, on the phone and in the bots); a question in plain text has none, so the person who is
 * away from the computer never gets one. Kip wrote such prompts twice when asked for a thread "that asks first".
 */
export const asksInText = (prompt: string): boolean =>
  /\b(?:ask|wait|get|obtain|request|seek|require)\b[^.!?\n]{0,70}\b(?:confirmation|(?:user|they|person|me|i|human) confirms?|to confirm (?:it|this|that|before|first)|permission|approval|go-?ahead|(?:their|his|her|a|my|explicit) (?:yes|ok|okay))\b/i.test(prompt) ||
  /\b(?:do not|don't|never)\b[^.!?\n]{0,60}\b(?:until|before|without)\b[^.!?\n]{0,40}\b(?:confirm\w*|approv\w*|permission|says? yes)\b/i.test(prompt);
