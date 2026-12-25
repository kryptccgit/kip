// Plugins tab: what each plugin still needs on this computer. Looks only: nothing here installs, downloads or
// starts anything. The list itself is shared/plugins.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { systemPreferences } from 'electron';
import { PLUGINS, type PluginCheck, type PluginOs, type PluginStatus } from '../shared/plugins';
import * as android from './android';
import * as packs from './packs';
import * as ocr from './ocr';
import * as imagegen from './imagegen';
import * as share from './share';
import * as recording from './recording';
import * as docker from './docker';
import * as deskinput from './deskinput';
import * as kryptpay from './kryptpay';
import * as kryptbio from './kryptbio';
import * as forge from './forge';
import * as githubacct from './githubacct';
import * as issues from './issues';
import { HUBS } from './hubs';
import * as databases from './databases';
import * as codesearch from './codesearch';
import * as piper from './piper';
import * as link from './link';
import * as voice from './voice';
import * as pane from './pane';
import { deskReach } from '../shared/desk';
import * as store from './store';
import * as vphone from './vphone';

const here = (): PluginOs => (process.platform === 'win32' || process.platform === 'darwin' ? process.platform : 'linux');
const gb = (n: number): string => `${(n / 1024 ** 3).toFixed(1)} GB`;

async function androidChecks(): Promise<PluginCheck[]> {
  const st = await android.state();
  const out: PluginCheck[] = [{ label: 'Android SDK', ok: !!st.sdk, note: st.sdk ?? 'Not found in ANDROID_HOME or the default SDK folder.' }];
  if (!st.sdk) return out;
  const acc = await android.accel();
  out.push({ label: 'Emulator', ok: !!acc, note: acc ? undefined : 'Add "Android Emulator" in Android Studio\'s SDK Manager.' });
  if (acc) out.push({ label: 'Hardware acceleration', ok: acc.ok, note: acc.note });
  out.push({ label: 'A device to start', ok: st.avds.length > 0, note: st.avds.length ? st.avds.join(', ') : 'Make one in Android Studio, Device Manager.' });
  // macOS reports little free memory whatever is going on.
  if (process.platform !== 'darwin') out.push({ label: 'Free memory', advisory: true, ok: !st.lowMemory, note: `${gb(os.freemem())} free of ${gb(os.totalmem())}. An emulator wants about 2 GB.` });
  return out;
}

async function iphoneChecks(): Promise<PluginCheck[]> {
  const out: PluginCheck[] = [];
  if (process.platform === 'darwin') {
    const has = store.connectors().some((c) => c.enabled && /ios-simulator/.test(`${c.preset ?? ''} ${(c.args ?? []).join(' ')}`));
    return [
      { label: 'Xcode', ok: fs.existsSync('/Applications/Xcode.app'), note: fs.existsSync('/Applications/Xcode.app') ? undefined : 'Not in /Applications.' },
      { label: 'iOS Simulator connector', ok: has, note: has ? undefined : 'Add it in Settings, Connectors.' },
    ];
  }
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
    const app = fs.existsSync(path.join(local, 'Programs', 'vphone-windows'));
    out.push({ label: 'vphone-windows', advisory: true, ok: app, note: app ? undefined : 'Not in its default folder (fine if you put it elsewhere).' });
    const phone = fs.existsSync(path.join(local, 'vphone-windows', 'phone', 'Disk.img'));
    out.push({ label: 'A phone made', advisory: true, ok: phone, note: phone ? undefined : 'None in the default phone folder (fine if yours is elsewhere).' });
    if (!phone) {
      // Advice only: the phone can be made on another drive.
      let free = -1;
      try {
        const f = fs.statfsSync(local);
        free = f.bavail * f.bsize;
      } catch {
        // no figure
      }
      out.push({ label: 'Free disk for making one', advisory: true, ok: free < 0 || free >= 150 * 1024 ** 3, note: `${free < 0 ? '' : `${Math.round(free / 1024 ** 3)} GB free on this drive. `}Making a phone wants about 150 GB while it is made.` });
    }
  } else {
    const sock = vphone.socketPath() ?? '';
    out.push({ label: 'Control socket', ok: fs.existsSync(sock), note: fs.existsSync(sock) ? sock : `${sock} is not there: start the phone with VSOCK=uds.` });
  }
  const h = await vphone.health();
  out.push({ label: 'A phone answering', ok: h.ok, note: h.note });
  return out;
}

async function recordingChecks(): Promise<PluginCheck[]> {
  const f = await recording.check();
  const used = [pane.mounted() && 'Preview tools', android.mounted() && 'Android'].filter(Boolean);
  // Either one is enough: the emulator records without ffmpeg.
  return [
    { label: 'ffmpeg, for the preview page', ok: f.ok, note: f.note, advisory: android.mounted() },
    { label: 'Something to record', ok: used.length > 0, note: used.length ? used.join(', ') : 'Turn on Preview tools (Settings, Connectors) or the Android plugin: recording adds its tool to those.' },
  ];
}

async function imageChecks(): Promise<PluginCheck[]> {
  const c = await imagegen.check();
  const out: PluginCheck[] = [{ label: 'ComfyUI running', ok: c.server.ok, note: c.server.note }];
  if (c.server.ok) out.push({ label: 'An image model', ok: c.models.length > 0, note: c.models.length ? c.models.slice(0, 4).join(', ') + (c.models.length > 4 ? ` and ${c.models.length - 4} more` : '') : 'None yet: add one to its models/checkpoints folder.' });
  return out;
}

async function ocrChecks(): Promise<PluginCheck[]> {
  const c = await ocr.check();
  const s = store.settings();
  const used = [s.iphoneTools && 'iPhone', s.androidTools && 'Android', deskReach(s, process.platform) !== 'off' && 'Desktop control'].filter(Boolean);
  return [
    { label: 'Can read here', ok: c.ok, note: c.note },
    { label: 'A plugin to read for', ok: used.length > 0, note: used.length ? used.join(', ') : 'Turn on iPhone, Android or Desktop control: screen reading adds its tool to those.' },
  ];
}

function linkChecks(): PluginCheck[] {
  const a = link.addresses()[0];
  const st = link.state();
  const out: PluginCheck[] = [{ label: 'Tailscale connected', ok: !!a, note: a ? `This computer is ${a}.` : 'No Tailscale address on this computer: install Tailscale and sign in.' }];
  if (st.on) out.push({ label: 'Listening for your other computers', ok: st.listening && !st.error, note: st.error ?? undefined });
  out.push({ label: 'A linked computer', ok: st.peers.length > 0, note: st.peers.length ? st.peers.map((p) => p.name).join(', ') : 'None yet: link one below.', advisory: true });
  return out;
}

async function desktopChecks(): Promise<PluginCheck[]> {
  const mac = process.platform === 'darwin';
  // Asked without a prompt: these only look.
  const sees = !mac || systemPreferences.getMediaAccessStatus('screen') === 'granted';
  const no = mac ? (systemPreferences.isTrustedAccessibilityClient(false) ? null : 'Allow Kip Agent under System Settings, Privacy and Security, Accessibility.') : process.platform === 'linux' ? await deskinput.linuxMissing() : null;
  return [
    { label: 'Screenshots', ok: sees, note: sees ? undefined : 'Allow Kip Agent under System Settings, Privacy and Security, Screen Recording.' },
    // Not needed when agents may only look.
    { label: 'Mouse and keyboard', ok: !no, note: no ?? undefined, advisory: deskReach(store.settings(), process.platform) === 'look' },
  ];
}

/** What each plugin still needs here. Asked when the tab opens or on Check again, never on a timer. */
export async function status(): Promise<PluginStatus[]> {
  const os_ = here();
  await packs.freshPath();
  const all = await Promise.all(
    PLUGINS.map(async (p): Promise<PluginStatus> => {
      let checks: PluginCheck[] = [];
      try {
        checks = p.id === 'kryptpay' ? await kryptpay.check() : p.id === 'kryptbio' ? kryptbio.check() : p.id === 'github' ? githubacct.check() : p.id === 'gitlab' ? await forge.gitlabCheck() : p.id === 'issues' ? await issues.check() : p.id === 'marketo' ? HUBS[0].check() : p.id === 'editor' ? HUBS[1].check() : p.id === 'databases' ? databases.check() : p.id === 'codesearch' ? await codesearch.check() : p.id === 'voices' ? piper.check() : p.id === 'android' ? await androidChecks() : p.id === 'iphone' ? await iphoneChecks() : p.id === 'ocr' ? await ocrChecks() : p.id === 'images' ? await imageChecks() : p.id === 'share' ? [{ label: 'cloudflared installed', ...(await share.check()) }] : p.id === 'recording' ? await recordingChecks() : p.id === 'docker' ? [{ label: 'Docker running', ...(await docker.check()) }] : p.id === 'dictation' ? await voice.checkLocal() : p.id === 'link' ? linkChecks() : p.id === 'desktop' ? await desktopChecks() : [{ label: 'Built in', ok: true, note: 'Nothing to install.' }];
      } catch (e) {
        checks = [{ label: 'Check', ok: false, note: (e as Error).message.slice(0, 200) }];
      }
      // What is merely advice (a folder that may be elsewhere, disk for later) does not hold "ready" back.
      const hard = checks.filter((c) => !c.advisory);
      return { id: p.id, os: os_, checks, ready: !!p.routes[os_] && hard.every((c) => c.ok) };
    }),
  );
  return all;
}
