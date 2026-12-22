import { useEffect, useMemo, useState } from 'react';
import type { EnvSaveResult, EnvVarView } from '@shared/types';
import { kept } from '../../lib/kept';
import { ENV_LIMITS, parseEnv, validName, warnName } from '@shared/envfile';
import { useApp } from '../../state/store';
import { BTN, BTN_DANGER, BTN_PRIMARY, Heading, Pill } from './parts';
import { Toggle } from '../ui';

// Settings, Env variables: variables every thread, agent and terminal starts with, in every project
// (electron/envvars.ts). The values go to main and stay there: this page gets names back, never values.

const SAMPLE = 'DATABASE_URL=postgres://localhost:5432/app\nSTRIPE_SECRET_KEY=sk_test_...\n# a whole .env file works';

export function EnvTab() {
  const toast = useApp((s) => s.toast);
  const hide = useApp((s) => s.settings.hideSecrets !== false);
  const [vars, setVars] = useState<EnvVarView[] | null>(null);
  const [draft, setDraft] = useState('');
  const [last, setLast] = useState<EnvSaveResult | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void window.krypt.envList().then(setVars), []);

  // What Save would do with the text as it stands. Main decides again when it is saved.
  const found = useMemo(() => {
    const p = parseEnv(draft);
    return { ok: p.vars.filter((v) => validName(v.name)).map((v) => v.name), no: p.vars.filter((v) => !validName(v.name)).map((v) => v.name), bad: p.bad };
  }, [draft]);

  const save = (): void => {
    if (!found.ok.length || busy) return;
    setBusy(true);
    void window.krypt
      .envSave(draft)
      .then((r) => {
        setVars(r.vars);
        setLast(r);
        setDraft('');
        const n = r.saved.length;
        const missed = r.refused.length + r.bad.length;
        toast(n ? 'ok' : 'warn', n ? `Saved ${n} ${n === 1 ? 'variable' : 'variables'}${missed ? `, ${missed} not saved` : ''}.` : 'Nothing was saved.');
      })
      .finally(() => setBusy(false));
  };
  const remove = (name: string): void => {
    setAsking(null);
    void window.krypt.envRemove(name).then((l) => (setVars(l), toast('ok', `Removed ${name}.`)));
  };

  const askOn = useApp((st) => st.settings.envAsk);
  const [refsOn, setRefsOn] = useState(() => !!useApp.getState().settings.opRefs);
  const [reading, setReading] = useState(false);
  const refs = (v: boolean | 'again'): void => {
    if (reading) return;
    setReading(true);
    void window.krypt
      .envRefs(v)
      .then((r) => (setRefsOn(r.on), setVars(r.vars)))
      .finally(() => setReading(false));
  };
  const anyRef = !!vars?.some((v) => v.ref);
  return (
    <div>
      <Heading note="Every thread, whichever agent or model runs it, and the terminal panel start with these, in every project. So do a project's setup commands and an automation's checks. Paste them as NAME=value, one to a line.">Add variables</Heading>
      <textarea
        className="input block h-36 w-full resize-y font-mono text-xs leading-relaxed"
        placeholder={SAMPLE}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        aria-label="Variables to add, as NAME=value lines"
        data-private
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <div className="mt-2 flex items-start gap-3">
        <div className="min-w-0 flex-1 text-[11px] leading-relaxed text-white/45">
          {draft.trim() ? (
            <>
              {found.ok.length > 0 && (
                <div>
                  {found.ok.length} to save: <span className="font-mono text-white/70">{found.ok.join(', ')}</span>
                </div>
              )}
              {found.ok
                .filter((n) => warnName(n))
                .map((n) => (
                  <div key={n} className="text-amber-200/80">
                    <span className="font-mono">{n}</span>: {warnName(n)}.
                  </div>
                ))}
              {found.no.map((n) => (
                <div key={n} className="text-amber-200/80">
                  <span className="font-mono">{n.slice(0, 60)}</span> is not a name a variable can have.
                </div>
              ))}
              {found.bad.slice(0, 4).map((b) => (
                <div key={b.line} className="text-amber-200/80">
                  Line {b.line}: {b.why}.
                </div>
              ))}
              {found.bad.length > 4 && <div className="text-amber-200/80">And {found.bad.length - 4} more lines like it.</div>}
            </>
          ) : (
            <>{kept()}. A value is never shown again here: paste its name again to replace it.</>
          )}
        </div>
        <button className={BTN_PRIMARY} disabled={!found.ok.length || busy} onClick={save}>
          Save
        </button>
      </div>
      {last && (last.refused.length > 0 || last.bad.length > 0) && (
        <div className="mt-3 rounded-lg border border-amber-300/20 bg-amber-300/[0.04] px-3 py-2 text-[11px] leading-relaxed text-amber-100/80">
          <div className="font-semibold">Not saved</div>
          {last.refused.map((r) => (
            <div key={r.name}>
              <span className="font-mono">{r.name}</span>: {r.why}.
            </div>
          ))}
          {last.bad.slice(0, 6).map((b) => (
            <div key={b.line}>
              Line {b.line}: {b.why}.
            </div>
          ))}
        </div>
      )}

      <label data-env-ask className="mt-4 flex items-start justify-between gap-4 rounded-xl border border-white/[0.08] px-3 py-2.5">
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-white/85">Agents may ask for a secret</span>
          <span className="mt-0.5 block text-[11px] leading-relaxed text-white/45">
            An agent that needs a key it does not have asks with a card in its thread. You type the value into the card; it is saved here and is not put in the chat. The agent picks only the name; when it is one that changes how the app runs, the card says what it changes. Off: agents have no such tool.
          </span>
        </span>
        <Toggle on={!!askOn} onChange={(v) => void useApp.getState().saveSettings({ envAsk: v })} />
      </label>

      <div data-env-refs className="mt-2 flex items-start justify-between gap-4 rounded-xl border border-white/[0.08] px-3 py-2.5">
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-white/85">Read 1Password references</span>
          <span className="mt-0.5 block text-[11px] leading-relaxed text-white/45">
            Save a variable as one reference (NAME=op://vault/item/field) and its value is read with your own 1Password command-line program, op, when the app starts and when you save it. 1Password asks you to approve. Only the reference is kept on disk; the value stays in memory until you quit. Off: the reference is passed on as text. Not tried against a real 1Password yet.
          </span>
          {refsOn && anyRef && (
            <button className={`${BTN} mt-2`} disabled={reading} onClick={() => refs('again')} data-env-refs-again>
              {reading ? 'Reading' : 'Read again'}
            </button>
          )}
        </span>
        <Toggle on={refsOn} onChange={(v) => refs(v)} />
      </div>

      <Heading note={vars?.length ? `${vars.length} of ${ENV_LIMITS.count}. A thread that is open has them from its next message. A terminal that is already open keeps what it started with.` : undefined}>Saved</Heading>
      {vars === null ? null : vars.length === 0 ? (
        <div className="text-xs text-white/45">None yet.</div>
      ) : (
        <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08]">
          {vars.map((v) => (
            <div key={v.name} className="flex items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-xs text-white/90" title={v.name}>
                  {v.name}
                </div>
                {v.warn && <div className="mt-0.5 text-[11px] leading-relaxed text-amber-200/75">Heads up: {v.warn}.</div>}
                {v.ref === 'off' && <div className="mt-0.5 text-[11px] leading-relaxed text-white/45">A 1Password reference. The switch above is off, so programs get the reference as text.</div>}
                {v.ref === 'waiting' && <div className="mt-0.5 text-[11px] leading-relaxed text-white/45">A 1Password reference, not read yet.</div>}
                {v.refWhy && (
                  <div className="mt-0.5 text-[11px] leading-relaxed text-amber-200/75">
                    {v.ref === 'read' ? 'The last read failed, so the earlier value is still used' : 'Not read, so programs get the reference as text'}: {v.refWhy}.
                  </div>
                )}
              </div>
              {v.ref === 'read' && <Pill tone="ok">from 1Password</Pill>}
              {v.hidden && hide && (
                <span title="Hide secrets is on: where a command prints this value, the model reads a blank in its place.">
                  <Pill tone="ok">hidden from the model</Pill>
                </span>
              )}
              {asking === v.name ? (
                <>
                  <button className={BTN_DANGER} onClick={() => remove(v.name)}>
                    Remove it
                  </button>
                  <button className={BTN} onClick={() => setAsking(null)}>
                    Keep
                  </button>
                </>
              ) : (
                <button className={BTN} onClick={() => setAsking(v.name)} aria-label={`Remove ${v.name}`}>
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <Heading>Good to know</Heading>
      <ul className="space-y-1.5 text-xs leading-relaxed text-white/55">
        <li>An agent can read these with a command, as it can read a .env file. Save here only what you would let an agent use.</li>
        <li>
          {hide
            ? 'Hide secrets is on: a saved key, token or password is blanked from what a command prints before the model reads it. Codex and other agents run their own commands, so nothing is blanked there.'
            : 'Hide secrets is off (Rules and limits): a value a command prints reaches the model as it is.'}
        </li>
        <li>Most .env loaders keep a variable that is already set, so a name saved here wins over the same name in a project&apos;s own .env file.</li>
        <li>No name is refused. Where one changes more than a project (an agent&apos;s account or server, a proxy, what every program loads), the line under it says what.</li>
      </ul>
    </div>
  );
}
