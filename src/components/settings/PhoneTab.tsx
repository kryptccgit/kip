import { useEffect, useState } from 'react';
import { Copy, RefreshCw, X } from 'lucide-react';
import { useApp } from '../../state/store';
import { cls } from '../../lib/format';
import { Toggle } from '../ui';
import { GlassSegmented } from '../glass/GlassSegmented';
import { BTN, BTN_PRIMARY, Heading, Pill, Row } from './parts';

// Approving from a phone: a page on this network, and the person's own Telegram bot.

export function PhoneTab() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const phone = useApp((s) => s.phone);
  const setPhone = useApp((s) => s.setPhone);
  const toast = useApp((s) => s.toast);
  const [token, setToken] = useState('');
  const [dToken, setDToken] = useState('');
  const [dName, setDName] = useState('');
  useEffect(() => void window.krypt.phone.state().then(setPhone), [setPhone]);
  const copy = (t: string): void => void navigator.clipboard.writeText(t).then(() => toast('ok', 'Copied.'));
  const lan = phone?.lan;
  const tgs = phone?.telegram;
  const dcs = phone?.discord;
  // Names are kept by main, which drops what is not a Discord username: say so when nothing of what was typed stayed.
  const setNames = (list: string[]): Promise<void> => window.krypt.phone.setDiscordNames(list).then(() => window.krypt.phone.state().then(setPhone));
  const addNames = (): void => {
    // Every piece must be a username as Discord writes them. A display name ("Max W") is refused whole, never cut down to a word of it.
    const typed = dName.split(/[,;]+/).map((x) => x.trim().replace(/^@/, '').toLowerCase()).filter(Boolean);
    if (!typed.length || typed.some((x) => !/^[a-z0-9_.]{2,32}$/.test(x))) return toast('warn', 'That is not a Discord username: 2 to 32 lowercase letters, digits, underscores or periods, no spaces. It is the name under the display name on a profile.');
    void window.krypt.phone.setDiscordNames([...(dcs?.people.map((x) => x.name) ?? []), ...typed]).then(() => {
      setDName('');
      void window.krypt.phone.state().then(setPhone);
    });
  };

  const [naming, setNaming] = useState('');
  const beKip = async (where: 'telegram' | 'discord'): Promise<void> => {
    setNaming(where);
    const no = await window.krypt.phone.beKip(where).catch((e: Error) => e.message);
    setNaming('');
    toast(no ? 'warn' : 'ok', no ?? (where === 'discord' ? 'Your bot is Kip Warden now, picture and all.' : 'Your bot is Kip Warden now. Its picture is set in @BotFather (/setuserpic).'));
  };

  return (
    <>
      <Heading note="A page for your phone on the same Wi-Fi: what is running, what waits on you with Allow and Deny, Kip's list, and a box to ask Kip. Nothing leaves your network.">On this network</Heading>
      <Row label="Phone page" hint={lan?.error ?? (lan?.listening ? 'Listening. Windows may ask once whether to let Kip Agent on the network: allow private networks.' : 'Off.')}>
        <Toggle on={settings.phone} onChange={(v) => void save({ phone: v })} />
      </Row>
      {settings.phone && lan?.listening && lan.urls.length > 0 && (
        <div data-private className="glass-card flex gap-4 rounded-xl p-3.5">
          {lan.qr && <img src={lan.qr} alt="Code to scan with your phone" className="h-[150px] w-[150px] shrink-0 rounded-lg" />}
          <div className="min-w-0 flex-1 text-xs">
            <div className="text-sm font-semibold text-white">Scan with your phone&apos;s camera</div>
            <div className="mt-1 text-krypt-muted">The address holds a secret: anyone with it on your network can answer approvals. Keep it to yourself, and make a new one if it gets out.</div>
            {lan.urls.map((u) => (
              <div key={u} className="mt-2 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-white/60">{u.replace(/#t=.*/, '#t=…')}</code>
                <button title="Copy the full address" onClick={() => copy(u)} className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-white">
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <button onClick={() => void window.krypt.phone.newLink().then(() => toast('ok', 'New address. The old one stopped working.'))} className={cls(BTN, 'mt-3 flex items-center gap-1.5')}>
              <RefreshCw className="h-3.5 w-3.5" /> New address
            </button>
          </div>
        </div>
      )}
      <Row label="Threads on the phone" hint="A line each: titles and what they are doing. Read: open a thread and see its last messages, with keys and tokens hidden. Read, message, stop: also write to a thread or stop its turn. A thread in a freer mode than your default takes messages from this computer only.">
        <GlassSegmented<'off' | 'read' | 'full'>
          size="xs"
          value={settings.phoneThreads ?? 'read'}
          onChange={(v) => void save({ phoneThreads: v })}
          options={[
            { value: 'off', label: 'A line each' },
            { value: 'read', label: 'Read' },
            { value: 'full', label: 'Read, message, stop' },
          ]}
        />
      </Row>
      <Row label="Port" hint="The page listens on all of this computer's network addresses, on this port.">
        <input
          type="number"
          className="input w-[100px] py-1.5 text-xs"
          defaultValue={settings.phonePort}
          onBlur={(e) => {
            const n = parseInt(e.target.value, 10);
            if (n > 1023 && n < 65536 && n !== settings.phonePort) void save({ phonePort: n });
          }}
        />
      </Row>

      <Heading
        note={
          <>
            Works anywhere. The bot is Kip: message him to start, check or stop threads, and approvals arrive with Allow and Deny. It is your own bot: make one with{' '}
            <button onClick={() => void window.krypt.openExternal('https://t.me/BotFather')} className="text-krypt-purple hover:text-white">
              @BotFather
            </button>{' '}
            (/newbot) and paste its token here. Telegram carries these messages, so it sees thread names, commands and Kip&apos;s replies.
          </>
        }
      >
        Kip on Telegram
      </Heading>
      <Row label="Telegram bot" hint={tgs?.error ?? (tgs?.linked ? `Linked${tgs.bot ? ` to ${tgs.bot}` : ''}.` : tgs?.hasToken ? 'Waiting for you to send the code to the bot.' : 'Paste a bot token below.')}>
        <Toggle on={settings.telegram} onChange={(v) => void save({ telegram: v })} />
      </Row>
      <div className="flex gap-2">
        <input type="password" className="input flex-1 py-1.5 text-xs" placeholder={tgs?.hasToken ? 'Saved. Paste a new token to replace it.' : '123456:ABC-…'} value={token} onChange={(e) => setToken(e.target.value)} />
        <button disabled={!token.trim()} onClick={() => void window.krypt.phone.setBot(token).then(() => (setToken(''), settings.telegram || void save({ telegram: true })))} className={BTN_PRIMARY}>
          Save
        </button>
        {tgs?.hasToken && (
          <button onClick={() => void window.krypt.phone.setBot(null)} className={BTN}>
            Remove
          </button>
        )}
      </div>
      {settings.telegram && tgs?.hasToken && !tgs.refused && (
        <Row label="Name it Kip Warden" hint="Changes your bot's name on Telegram and adds a line about him.">
          <button data-be-kip="telegram" disabled={!!naming} onClick={() => void beKip('telegram')} className={BTN}>
            {naming === 'telegram' ? 'Changing…' : 'Make it Kip'}
          </button>
        </Row>
      )}
      {settings.telegram && tgs?.hasToken && !tgs.linked && !tgs.refused && tgs.code && (
        <div className="glass-card mt-3 rounded-xl p-3.5 text-sm">
          Send this code to {tgs.bot ?? 'your bot'} in Telegram: <span className="ml-1 font-mono text-lg tracking-[0.2em] text-white">{tgs.code}</span>
          <div className="mt-1 text-xs text-krypt-muted">Only the chat that sends it is linked. Everyone else gets no answer.</div>
        </div>
      )}
      {tgs?.linked && (
        <div className="mt-3 divide-y divide-white/[0.06]">
          <Row label="Tell me when threads finish" hint="Off: only approvals, checkpoints and Kip.">
            <Toggle on={settings.telegramDone} onChange={(v) => void save({ telegramDone: v })} />
          </Row>
          <div className="flex items-center gap-2 py-3">
            <Pill tone="ok">Linked</Pill>
            <button onClick={() => void window.krypt.phone.unlink()} className={BTN}>
              Unlink this chat
            </button>
          </div>
        </div>
      )}

      <Heading
        note={
          <>
            The same Kip through Discord, in a direct message. It is your own bot: in the{' '}
            <button onClick={() => void window.krypt.openExternal('https://discord.com/developers/applications')} className="text-krypt-purple hover:text-white">
              Developer Portal
            </button>{' '}
            make an application, open Bot, press Reset Token and paste it here. It needs no privileged intents. Then name who may use it: it answers nobody else. Add the app to your own account (Installation, User
            Install) to message it directly, or to a server to use it there. Discord carries these messages, so it sees thread names, commands and Kip&apos;s replies.
          </>
        }
      >
        Kip on Discord
      </Heading>
      <Row
        label="Discord bot"
        hint={dcs?.error ?? (!dcs?.hasToken ? 'Paste a bot token below.' : !dcs.people.length ? 'Name who may use it below. Until then it answers nobody.' : dcs.linked ? `Running${dcs.bot ? ` as ${dcs.bot}` : ''}.` : `Waiting for a first message${dcs.bot ? ` to ${dcs.bot}` : ''} from someone on the list.`)}
      >
        <Toggle on={!!settings.discordBot} onChange={(v) => void save({ discordBot: v })} />
      </Row>
      <div className="flex gap-2">
        <input type="password" className="input flex-1 py-1.5 text-xs" placeholder={dcs?.hasToken ? 'Saved. Paste a new token to replace it.' : 'Bot token'} value={dToken} onChange={(e) => setDToken(e.target.value)} />
        <button disabled={!dToken.trim()} onClick={() => void window.krypt.phone.setDiscord(dToken).then(() => (setDToken(''), settings.discordBot || void save({ discordBot: true })))} className={BTN_PRIMARY}>
          Save
        </button>
        {dcs?.hasToken && (
          <button onClick={() => void window.krypt.phone.setDiscord(null)} className={BTN}>
            Remove
          </button>
        )}
      </div>
      {settings.discordBot && dcs?.hasToken && dcs.bot !== 'Kip Warden' && (
        <Row label="Name it Kip Warden" hint="Changes your bot's name and picture on Discord to Kip's.">
          <button data-be-kip="discord" disabled={!!naming} onClick={() => void beKip('discord')} className={BTN}>
            {naming === 'discord' ? 'Changing…' : 'Make it Kip'}
          </button>
        </Row>
      )}
      <div className="mt-4 text-sm font-semibold text-white">Who may use it</div>
      <div className="mt-0.5 text-xs text-krypt-muted">
        Discord usernames, not display names: the lowercase name under the display name on a profile. The bot answers only these people. Each name is tied to the account that first uses it, so a name someone else
        takes later gets no answer. Everyone named here can talk to Kip and answer your approvals.
      </div>
      <div className="mt-2 flex gap-2">
        <input
          className="input flex-1 py-1.5 text-xs"
          placeholder="Your Discord username (several: commas between them)"
          value={dName}
          onChange={(e) => setDName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addNames()}
        />
        <button disabled={!dName.trim()} onClick={addNames} className={BTN_PRIMARY}>
          Add
        </button>
      </div>
      {!!dcs?.people.length && (
        <div className="mt-2 flex flex-wrap gap-2">
          {dcs.people.map((x) => (
            <span key={x.name || 'earlier'} className="glass-card flex items-center gap-2 rounded-lg py-1 pl-2.5 pr-1 text-xs text-white">
              <span className="font-mono">{x.name || 'linked earlier with a code'}</span>
              <span className={x.linked ? 'text-emerald-300/80' : 'text-white/40'}>{x.linked ? 'linked' : 'not seen yet'}</span>
              <button title="Take off the list" onClick={() => void setNames(dcs.people.filter((y) => y !== x).map((y) => y.name))} className="rounded p-1 text-krypt-muted hover:bg-white/10 hover:text-white">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {dcs?.note && <div className="mt-2 text-xs text-amber-200/80">{dcs.note}</div>}
      <div className="mt-3 divide-y divide-white/[0.06]">
        <Row label="Answer in servers" hint="Off: direct messages only. On: in a server it was added to, it also answers a message that mentions it (@bot status), from the people above only. Everyone in that channel reads what it answers.">
          <Toggle on={!!settings.discordServers} onChange={(v) => void save({ discordServers: v })} />
        </Row>
        <Row
          label="Approvals and notices go to"
          hint={`Write "here" to the bot where you want them: in a direct message${settings.discordServers ? ', or in a server channel (@bot here), where everyone in the channel sees them' : ''}.`}
        >
          <span className="text-xs text-white/75">{dcs?.home === 'server' ? 'A server channel' : dcs?.home === 'dm' ? 'A direct message' : 'Nowhere yet: message the bot once'}</span>
        </Row>
        <Row label="Tell me when threads finish" hint="Off: only approvals, checkpoints and Kip.">
          <Toggle on={!!settings.discordDone} onChange={(v) => void save({ discordDone: v })} />
        </Row>
      </div>
    </>
  );
}
