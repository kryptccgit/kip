import { useEffect, useState } from 'react';
import { useApp } from '../../state/store';
import { Toggle } from '../ui';
import { Row } from './parts';

// Settings, Rules and limits (and the Simple page): hide keys and tokens from the model (electron/secretguard.ts).

export function HideSecretsRow({ label = 'Hide secrets from the model' }: { label?: string }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const [n, setN] = useState(0);
  useEffect(() => void window.krypt.secretsHidden().then(setN), []);
  return (
    <Row
      label={label}
      hint={`Keys, tokens and private keys in what an agent reads (a .env file, a log, a tool's answer) are replaced before they reach the model's provider. An agent can't edit a line it saw hidden. Codex and other agents run their own commands, so this covers only the app's own tools for them.${n ? ` Hidden since the app started: ${n}.` : ''}`}
    >
      <Toggle on={settings.hideSecrets !== false} onChange={(v) => void save({ hideSecrets: v })} />
    </Row>
  );
}
