import type { Settings } from '@shared/types';
import { useApp } from '../../state/store';

// What the message box's microphone does once the person stops talking (shared/silence.ts). In Voice input, and on
// Simple's own page, which does not show the General tab.

type End = NonNullable<Settings['voiceEnd']>;
const HINT: Record<End, string> = {
  box: 'The mic closes and your words land in the message box, ready to check and send.',
  send: 'The mic closes and your message goes straight out. Esc while you talk throws it away.',
  press: 'The mic stays open until you press it again.',
};
export const useVoiceEndHint = (): string => HINT[useApp((s) => s.settings.voiceEnd) ?? 'box'];

export function VoiceEndSelect() {
  const end = useApp((s) => s.settings.voiceEnd) ?? 'box';
  const save = useApp((s) => s.saveSettings);
  return (
    <select data-voice-end aria-label="When you stop talking" className="input w-[180px] py-1.5 text-xs" value={end} onChange={(e) => void save({ voiceEnd: e.target.value as End })}>
      <option value="box" className="bg-krypt-panel">Put it in the box</option>
      <option value="send" className="bg-krypt-panel">Send it</option>
      <option value="press" className="bg-krypt-panel">Keep listening</option>
    </select>
  );
}
