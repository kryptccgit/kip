// Kip Agent for Chrome: lets Kip Agent (the app on this computer) use the browser for the person: list and
// open tabs, read a page (its text, and its links, buttons and fields, numbered), click, type, press keys, scroll,
// take a screenshot. It only ever connects to the app on this computer (127.0.0.1), and only after both sides prove
// they hold the pairing code the person pasted from the app (an HMAC over fresh random values, each way): no other
// program on the computer can pose as the app. It never reads out or types into password, card or code fields. Tabs
// the agent opens go in a purple "Kip Agent" group, so you can see them. Adapted from the Kippy extension.

const URL_ = 'ws://127.0.0.1:47825/ext';
let ws = null;
let retry = null;
/** Both proofs are in: only now are commands taken. */
let trusted = false;
/** What the popup shows when not connected. */
let note = '';
// Kept in session storage, which outlives the worker's sleep:
//   replaced: another browser (a second profile, Edge, Brave) took the app's socket; this one stays off until the person
//             presses "Use this browser", or the two would take it from each other every few seconds.
//   refused:  the app did not take this code; nothing is tried again until a code is saved.
let replaced = false;
let refused = false;

async function flags() {
  try {
    const s = await chrome.storage.session.get(['replaced', 'refused']);
    replaced = replaced || !!s.replaced;
    refused = refused || !!s.refused;
  } catch {
    // No storage: the flags in memory are all there is.
  }
}
async function setFlag(k, v) {
  if (k === 'replaced') replaced = v;
  else refused = v;
  try {
    if (v) await chrome.storage.session.set({ [k]: true });
    else await chrome.storage.session.remove(k);
  } catch {
    // Memory only.
  }
}
async function code() {
  try {
    return String((await chrome.storage.local.get('pair')).pair || '');
  } catch {
    return '';
  }
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function mac(c, what) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(c.replace(/[\s-]/g, '').toUpperCase()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(what)));
}
function same(a, b) {
  if (typeof a !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function auto() {
  await flags();
  if (replaced || refused) return badge(false);
  if (!(await code())) {
    note = 'Not paired. Paste the code from Kip Agent (Settings, Connectors, Chrome) and press Save.';
    return badge(false);
  }
  void connect();
}

async function takeBack() {
  await setFlag('replaced', false);
  await setFlag('refused', false);
  void connect();
}

function badge(on) {
  chrome.action.setBadgeText({ text: on ? 'on' : note ? '!' : '' });
  chrome.action.setBadgeBackgroundColor({ color: on ? '#A855F7' : '#666666' });
  chrome.action.setTitle({ title: on ? 'Kip Agent: connected (your agents can use your tabs)' : `Kip Agent: ${note || 'waiting for the Kip Agent app'}` });
}

async function connect() {
  const c = await code();
  if (!c) return;
  // Chrome often starts the worker with two events at once: nothing may wait between this check and `ws = s`, or both
  // open a socket and the app drops one of them.
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  clearTimeout(retry);
  trusted = false;
  let proved = false;
  const mine = hex(crypto.getRandomValues(new Uint8Array(16)));
  let s;
  try {
    s = new WebSocket(URL_);
  } catch {
    retry = setTimeout(auto, 3000);
    return;
  }
  ws = s;
  s.onopen = () => s.send(JSON.stringify({ hello: chrome.runtime.getManifest().version, nonce: mine }));
  s.onclose = (e) => {
    // An older socket's late close says nothing about the one in use now.
    if (ws !== s) return;
    ws = null;
    trusted = false;
    if (e.code === 4001) {
      note = 'Another browser is connected to Kip Agent. Press "Use this browser" to take it back.';
      void setFlag('replaced', true);
      return badge(false);
    }
    if (e.code === 4003) {
      note = 'Kip Agent did not take this pairing code. Paste the current one from its Settings and press Save.';
      void setFlag('refused', true);
      return badge(false);
    }
    badge(false);
    retry = setTimeout(auto, note ? 30_000 : 3000);
  };
  s.onerror = () => undefined;
  s.onmessage = async (e) => {
    if (ws !== s) return;
    let m;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (!trusted) {
      // The pairing: the app proves itself first, then this side; nothing else is taken until then.
      if (!proved && typeof m.proof === 'string' && typeof m.nonce === 'string' && /^[0-9a-f]{32}$/.test(m.nonce)) {
        const theirs = await mac(c, `app|${mine}|${m.nonce}`);
        const ours = await mac(c, `ext|${m.nonce}|${mine}`);
        if (ws !== s) return;
        if (!same(m.proof, theirs)) {
          note = "This code does not match Kip Agent on this computer. Copy the code from its Settings, Connectors, Chrome and paste it here. (If it does match, another program is answering on Kip Agent's port; nothing was done for it.)";
          // 4004: the app then shows Not paired.
          return s.close(4004, 'code mismatch');
        }
        proved = true;
        s.send(JSON.stringify({ proof: ours }));
      } else if (proved && m.paired) {
        trusted = true;
        note = '';
        badge(true);
      }
      return;
    }
    if (m.cmd === 'ping') return s.send(JSON.stringify({ pong: true }));
    try {
      const result = await run(m.cmd, m.args || {});
      s.send(JSON.stringify({ id: m.id, ok: true, result }));
    } catch (err) {
      s.send(JSON.stringify({ id: m.id, ok: false, error: String(err && err.message ? err.message : err) }));
    }
  };
}

// The popup: the person pastes the code, or takes the app back from another browser.
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return;
  void (async () => {
    if (m && m.type === 'pair') {
      const c = String(m.code || '').replace(/[\s-]/g, '').toUpperCase();
      if (!/^[A-Z2-9]{32}$/.test(c)) return reply({ ok: false, note: 'That is not a pairing code: it is 32 letters and digits, from Kip Agent, Settings, Connectors, Chrome.' });
      await chrome.storage.local.set({ pair: c });
      note = '';
      if (ws) ws.close();
      await takeBack();
      return reply({ ok: true });
    }
    if (m && m.type === 'take') {
      await takeBack();
      return reply({ ok: true });
    }
    await flags();
    reply({ connected: trusted, paired: !!(await code()), replaced, refused, note });
  })();
  return true;
});

// The service worker may be stopped by Chrome: it comes back on these and connects again.
chrome.runtime.onStartup.addListener(auto);
chrome.runtime.onInstalled.addListener(auto);
chrome.alarms.create('krypt', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(auto);
auto();

// ── Tabs ──────────────────────────────────────────────────────────────────
async function target(tabId) {
  if (tabId) return chrome.tabs.get(Number(tabId));
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (t) return t;
  const [any] = await chrome.tabs.query({ active: true });
  if (!any) throw new Error('No browser tab is open.');
  return any;
}

function waitLoad(tabId, ms = 15000) {
  return new Promise((resolve) => {
    const done = () => {
      chrome.tabs.onUpdated.removeListener(on);
      clearTimeout(t);
      resolve();
    };
    const on = (id, info) => id === tabId && info.status === 'complete' && done();
    const t = setTimeout(done, ms);
    chrome.tabs.onUpdated.addListener(on);
    chrome.tabs.get(tabId).then((tab) => tab.status === 'complete' && done(), done);
  });
}

// Tabs the agent opens go in one purple group, so the person can see which ones are the agent's.
async function intoGroup(tab) {
  try {
    const groups = await chrome.tabGroups.query({ title: 'Kip Agent', windowId: tab.windowId });
    const groupId = await chrome.tabs.group({ tabIds: [tab.id], ...(groups[0] ? { groupId: groups[0].id } : { createProperties: { windowId: tab.windowId } }) });
    if (!groups[0]) await chrome.tabGroups.update(groupId, { title: 'Kip Agent', color: 'purple' });
  } catch {
    /* a window that can't have groups (an app window): leave it */
  }
}

const tabLine = (t) => ({ tabId: t.id, title: t.title, url: t.url, active: t.active, windowId: t.windowId });

function safeUrl(u) {
  let s = String(u || '').trim();
  if (!s) throw new Error('No address given.');
  if (/^(javascript|data|file|chrome|edge|about):/i.test(s) && !/^about:blank$/i.test(s)) throw new Error('Kip Agent does not open that kind of address.');
  if (!/^[a-z][\w+.-]*:\/\//i.test(s)) s = /\s/.test(s) || !/\./.test(s) ? `https://www.google.com/search?q=${encodeURIComponent(s)}` : `https://${s}`;
  return s;
}

// The app checked this tab for one site (and may have asked the person): act only while it is still there.
async function stillOn(tabId, host) {
  if (host == null) return;
  const hostOf = (u) => {
    try {
      return new URL(String(u || '')).host;
    } catch {
      return '';
    }
  };
  const t = await chrome.tabs.get(tabId);
  if (hostOf(t.url) !== host || (t.pendingUrl && hostOf(t.pendingUrl) !== host)) throw new Error('The tab went to another site since it was checked. Read it again before you act.');
}

const SECRET_FIELD = 'That is a password, card or security-code field. Kip Agent never types into those: ask the person to type it themselves.';

// ── In the page ───────────────────────────────────────────────────────────
// (These run inside the page: everything they need is inside them, or put on the extension's own window there by
// installSensitive, which inPage runs first. The page's scripts can't see or change that window.)

// The one test for fields Kip Agent never reads out, types into or presses keys in: passwords, card numbers,
// expiry and security codes, account numbers, one-time codes and PINs.
function installSensitive() {
  const WORDS = /password|passcode|card ?(number|num\b|no\b)|card ?verification|\bcc ?(number|num|no)\b|\bcvc|\bcvv|\bcsc\b|security ?code|\bexpir|\bexp\b|\bexp ?(date|month|year|mm|yy)|\bmm ?yy\b|\biban\b|\bssn\b|social ?security|\bpin\b|\botp\b|one ?time ?(code|pass)|verification ?code/;
  window.__kryptSensitive = (el) => {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName.toLowerCase();
    const type = String(el.getAttribute('type') || el.type || '').toLowerCase();
    const field = tag === 'textarea' || tag === 'select' || el.isContentEditable || (tag === 'input' && !/^(button|submit|reset|checkbox|radio|image|file|range|color|hidden)$/.test(type));
    if (!field) return false;
    if (type === 'password' || el.type === 'password') return true;
    const ac = String(el.getAttribute('autocomplete') || '').toLowerCase();
    if (/(^|\s)cc-|one-time-code|-password/.test(ac)) return true;
    const words = ['name', 'id', 'aria-label', 'placeholder', 'autocomplete']
      .map((k) => el.getAttribute(k) || '')
      .join(' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .toLowerCase();
    return WORDS.test(words);
  };
}

const SEL = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=option],[role=switch],[role=combobox],[role=searchbox],[role=textbox],[contenteditable=""],[contenteditable=true],[onclick]';

function pageRead(sel, find, max) {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
  };
  // Missing only if the page changed between the two injections: then every field counts as secret.
  const secret = window.__kryptSensitive || (() => true);
  let n = window.__kryptN || 0;
  const all = [];
  for (const el of document.querySelectorAll(sel)) {
    if (!visible(el)) continue;
    let id = el.getAttribute('data-krypt');
    if (!id) {
      id = String(++n);
      el.setAttribute('data-krypt', id);
    }
    const tag = el.tagName.toLowerCase();
    // A secret field's label never falls back to what is in it (its value, or its text when editable).
    const s = (tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable) && secret(el);
    const label = (
      s
        ? el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || ''
        : el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt') || (el.querySelector('img') && el.querySelector('img').alt) || ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    const kind = tag === 'a' ? 'link' : el.getAttribute('role') || (tag === 'input' ? `input:${el.type || 'text'}` : el.isContentEditable ? 'textbox' : tag);
    const r = el.getBoundingClientRect();
    const filled = s && !!(el.isContentEditable ? el.textContent : el.value);
    // A dropdown says which choice is picked, by its words.
    const picked = tag === 'select' && !s ? [...el.selectedOptions].map((o) => o.label.trim()).join(', ').slice(0, 60) : undefined;
    const value = s ? (filled ? '(filled)' : '(empty)') : tag === 'input' || tag === 'textarea' ? String(el.value || '').slice(0, 60) : picked;
    all.push({ id, kind, label, href: tag === 'a' && el.href ? String(el.href).slice(0, 160) : undefined, inView: r.top < innerHeight && r.bottom > 0, value, secret: s || undefined });
  }
  window.__kryptN = n;
  let els = all.filter((e) => e.label || e.href || /input|textarea|textbox|searchbox|combobox/.test(e.kind));
  if (find) {
    const words = String(find).toLowerCase().split(/\s+/).filter(Boolean);
    els = els
      .map((e) => {
        const t = `${e.label} ${e.href || ''}`.toLowerCase();
        return { e, s: words.filter((w) => t.includes(w)).length };
      })
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.e);
  }
  const text = (document.body ? document.body.innerText : '').replace(/\n{3,}/g, '\n\n').trim();
  return { title: document.title, url: location.href, text: text.slice(0, max), textLength: text.length, elements: els.slice(0, find ? 40 : 200), total: all.length, scroll: { y: Math.round(scrollY), height: document.documentElement.scrollHeight, view: innerHeight } };
}

// (Each page function carries its own copy of the finder: they run inside the page, apart from this file.)
function pageClick(sel, id, text) {
  const find = (sel, id, text) => {
    let el = id ? document.querySelector(`[data-krypt="${String(id).replace(/"/g, '')}"]`) : null;
    if (!el && text) {
      const want = String(text).toLowerCase().trim();
      let best = null;
      let bestScore = 0;
      for (const c of document.querySelectorAll(sel)) {
        const r = c.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        // Never matched on what is in a secret field: that would tell the agent what it holds.
        const hide = (window.__kryptSensitive || (() => true))(c);
        const t = (c.getAttribute('aria-label') || (hide ? '' : c.innerText || c.value) || c.getAttribute('placeholder') || c.getAttribute('title') || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (!t) continue;
        const s = t === want ? 3 : t.startsWith(want) ? 2 : t.includes(want) ? 1 : 0;
        if (s > bestScore) {
          best = c;
          bestScore = s;
        }
      }
      el = best;
    }
    return el;
    };
  const el = find(sel, id, text);
  if (!el) return { ok: false, error: id ? `There is no element ${id} on the page now (read the page again).` : `Nothing on the page says "${text}".` };
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const hide = (window.__kryptSensitive || (() => true))(el);
  const label = (el.getAttribute('aria-label') || (hide ? el.getAttribute('placeholder') : el.innerText || el.value) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return { ok: true, x, y, label, href: el.href ? String(el.href) : undefined };
}

function pageSyntheticClick(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return false;
  const o = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 };
  el.dispatchEvent(new PointerEvent('pointerdown', o));
  el.dispatchEvent(new MouseEvent('mousedown', o));
  el.dispatchEvent(new PointerEvent('pointerup', o));
  el.dispatchEvent(new MouseEvent('mouseup', o));
  el.click();
  return true;
}

function pageType(sel, id, text, value, clear, submit) {
  const find = (sel, id, text) => {
    let el = id ? document.querySelector(`[data-krypt="${String(id).replace(/"/g, '')}"]`) : null;
    if (!el && text) {
      const want = String(text).toLowerCase().trim();
      let best = null;
      let bestScore = 0;
      for (const c of document.querySelectorAll(sel)) {
        const r = c.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        // Never matched on what is in a secret field: that would tell the agent what it holds.
        const hide = (window.__kryptSensitive || (() => true))(c);
        const t = (c.getAttribute('aria-label') || (hide ? '' : c.innerText || c.value) || c.getAttribute('placeholder') || c.getAttribute('title') || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (!t) continue;
        const s = t === want ? 3 : t.startsWith(want) ? 2 : t.includes(want) ? 1 : 0;
        if (s > bestScore) {
          best = c;
          bestScore = s;
        }
      }
      el = best;
    }
    return el;
    };
  const el = find(sel, id, text);
  if (!el) return { ok: false, error: id ? `There is no element ${id} on the page now (read the page again).` : `No field on the page says "${text}".` };
  if ((window.__kryptSensitive || (() => true))(el)) return { ok: false, error: 'That is a password, card or security-code field. Kip Agent never types into those: ask the person to type it themselves.' };
  el.scrollIntoView({ block: 'center' });
  el.focus();
  let picked = '';
  if (el.tagName === 'SELECT') {
    // A dropdown takes only one of its own choices: given anything else it goes blank.
    const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const want = norm(value);
    const open = [...el.options].filter((o) => !o.disabled && !(o.parentElement && o.parentElement.tagName === 'OPTGROUP' && o.parentElement.disabled));
    const part = want ? open.filter((o) => norm(o.label).includes(want) || norm(o.text).includes(want)) : [];
    const o = open.find((x) => norm(x.label) === want || norm(x.text) === want) || open.find((x) => norm(x.value) === want) || (part.length === 1 ? part[0] : null);
    if (!o) return { ok: false, options: open.slice(0, 30).map((x) => x.label.replace(/\s+/g, ' ').trim().slice(0, 80)), more: Math.max(0, open.length - 30) };
    el.selectedIndex = o.index;
    picked = o.label.replace(/\s+/g, ' ').trim().slice(0, 80);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (el.isContentEditable) {
    if (clear) document.execCommand('selectAll', false);
    document.execCommand('insertText', false, value);
  } else if ('value' in el) {
    const proto = Object.getPrototypeOf(el);
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    const next = clear ? value : `${el.value || ''}${value}`;
    if (setter) setter.call(el, next);
    else el.value = next;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } else return { ok: false, error: 'That element is not a field you can type in.' };
  let submitted = false;
  if (submit && el.form) {
    try {
      el.form.requestSubmit();
      submitted = true;
    } catch {
      /* Enter is pressed instead */
    }
  }
  return { ok: true, submitted, label: (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || '').slice(0, 80) + (picked ? ` = "${picked}"` : '') };
}

function pageScroll(how, id) {
  if (id) {
    const el = document.querySelector(`[data-krypt="${String(id).replace(/"/g, '')}"]`);
    if (el) el.scrollIntoView({ block: 'center' });
  } else if (how === 'top') scrollTo(0, 0);
  else if (how === 'bottom') scrollTo(0, document.documentElement.scrollHeight);
  else scrollBy(0, (how === 'up' ? -0.85 : 0.85) * innerHeight);
  return { y: Math.round(scrollY), height: document.documentElement.scrollHeight, view: innerHeight };
}

// Whether the focused element of this frame is a secret field. Run in every frame: card fields often sit in a
// payment provider's frame, where the top page sees only the frame.
function pageFocusSecret() {
  return (window.__kryptSensitive || (() => true))(document.activeElement);
}

async function inPage(tabId, func, args, allFrames = false) {
  const target = { tabId, allFrames };
  await chrome.scripting.executeScript({ target, func: installSensitive });
  const rs = await chrome.scripting.executeScript({ target, func, args });
  if (allFrames) return rs.map((r) => r && r.result);
  return rs[0] ? rs[0].result : undefined;
}

// Whether a key would put text into a secret field (a character or a space): those keys wait for the person. A paste is refused in any field ('key' in run).
async function keyIntoSecret(tabId, combo) {
  const key = parseKeys(combo).key.toLowerCase();
  if (KEYS[key] && key !== 'space') return false;
  try {
    return (await inPage(tabId, pageFocusSecret, [], true)).some(Boolean);
  } catch {
    return true;
  }
}

// ── Real (trusted) input through Chrome's debugger: some pages ignore made-up clicks and keys ──
const KEYS = { enter: [13, 'Enter', '\r'], escape: [27, 'Escape'], esc: [27, 'Escape'], tab: [9, 'Tab'], backspace: [8, 'Backspace'], delete: [46, 'Delete'], space: [32, ' ', ' '], arrowdown: [40, 'ArrowDown'], down: [40, 'ArrowDown'], arrowup: [38, 'ArrowUp'], up: [38, 'ArrowUp'], arrowleft: [37, 'ArrowLeft'], left: [37, 'ArrowLeft'], arrowright: [39, 'ArrowRight'], right: [39, 'ArrowRight'], pagedown: [34, 'PageDown'], pageup: [33, 'PageUp'], home: [36, 'Home'], end: [35, 'End'], f5: [116, 'F5'] };

async function withDebugger(tabId, fn) {
  const t = { tabId };
  await chrome.debugger.attach(t, '1.3');
  try {
    return await fn((method, params) => chrome.debugger.sendCommand(t, method, params));
  } finally {
    await chrome.debugger.detach(t).catch(() => undefined);
  }
}

async function trustedClick(tabId, x, y) {
  await withDebugger(tabId, async (send) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  });
}

function parseKeys(combo) {
  const parts = String(combo).split('+').map((p) => p.trim()).filter(Boolean);
  let mods = 0;
  let key = '';
  for (const p of parts) {
    const l = p.toLowerCase();
    if (l === 'alt') mods |= 1;
    else if (l === 'ctrl' || l === 'control') mods |= 2;
    else if (l === 'meta' || l === 'cmd' || l === 'win') mods |= 4;
    else if (l === 'shift') mods |= 8;
    else key = p;
  }
  return { mods, key };
}

async function trustedKeys(tabId, combo) {
  const { mods, key } = parseKeys(combo);
  const k = KEYS[key.toLowerCase()];
  const ch = !k && key.length === 1 ? key : '';
  if (!k && !ch) throw new Error(`Kip Agent does not know the key "${key}".`);
  const vk = k ? k[0] : ch.toUpperCase().charCodeAt(0);
  const name = k ? k[1] : ch;
  const text = mods & 3 ? undefined : k ? k[2] : ch;
  await withDebugger(tabId, async (send) => {
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: name, windowsVirtualKeyCode: vk, modifiers: mods, text });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, windowsVirtualKeyCode: vk, modifiers: mods });
  });
}

// ── Commands from Kip Agent ───────────────────────────────────────────────────
async function run(cmd, a) {
  switch (cmd) {
    case 'tabs': {
      const tabs = await chrome.tabs.query({});
      return tabs.filter((t) => t.id !== undefined).map(tabLine);
    }
    case 'tab':
      return tabLine(await target(a.tabId));
    case 'open': {
      const url = safeUrl(a.url);
      let tab;
      if (a.newTab === false) {
        const t = await target(a.tabId);
        tab = await chrome.tabs.update(t.id, { url, active: true });
      } else {
        tab = await chrome.tabs.create({ url, active: true });
        await intoGroup(tab);
      }
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
      await waitLoad(tab.id);
      return tabLine(await chrome.tabs.get(tab.id));
    }
    case 'activate': {
      const t = await chrome.tabs.update(Number(a.tabId), { active: true });
      await chrome.windows.update(t.windowId, { focused: true }).catch(() => undefined);
      return tabLine(t);
    }
    case 'close':
      await chrome.tabs.remove(Number(a.tabId));
      return { closed: Number(a.tabId) };
    case 'back': {
      const t = await target(a.tabId);
      await chrome.tabs.goBack(t.id).catch(() => undefined);
      await waitLoad(t.id);
      return tabLine(await chrome.tabs.get(t.id));
    }
    case 'reload': {
      const t = await target(a.tabId);
      await chrome.tabs.reload(t.id);
      await waitLoad(t.id);
      return tabLine(await chrome.tabs.get(t.id));
    }
    case 'read': {
      const t = await target(a.tabId);
      await waitLoad(t.id, 8000);
      const r = await inPage(t.id, pageRead, [SEL, a.find || '', Math.min(Number(a.max) || 6000, 40000)]);
      return { tabId: t.id, ...r };
    }
    case 'click': {
      const t = await target(a.tabId);
      const at = await inPage(t.id, pageClick, [SEL, a.id ? String(a.id) : '', a.text || '']);
      if (!at || !at.ok) throw new Error(at ? at.error : 'The page did not answer.');
      await stillOn(t.id, a.host);
      if (a.trusted) await trustedClick(t.id, at.x, at.y);
      else await inPage(t.id, pageSyntheticClick, [at.x, at.y]);
      await new Promise((r) => setTimeout(r, 400));
      await waitLoad(t.id, 8000);
      const now = await chrome.tabs.get(t.id);
      return { clicked: at.label, href: at.href, now: tabLine(now) };
    }
    case 'type': {
      const t = await target(a.tabId);
      await stillOn(t.id, a.host);
      const r = await inPage(t.id, pageType, [SEL, a.id ? String(a.id) : '', a.field || '', String(a.text ?? ''), a.clear !== false, !!a.submit]);
      // The choices are the page's words: the app fences them, so they go back as an answer, not as an error.
      if (r && r.options) return { typed: false, options: r.options, more: r.more };
      if (!r || !r.ok) throw new Error(r ? r.error : 'The page did not answer.');
      if (a.submit && !r.submitted) await trustedKeys(t.id, 'Enter');
      if (a.submit) {
        await new Promise((res) => setTimeout(res, 500));
        await waitLoad(t.id, 8000);
      }
      return { typed: true, field: r.label, submitted: !!a.submit, now: tabLine(await chrome.tabs.get(t.id)) };
    }
    case 'key': {
      const t = await target(a.tabId);
      const pk = parseKeys(a.keys);
      // A paste would put the person's clipboard (often a password just copied) into the page, where read sees it.
      if (pk.mods & 6 && pk.key.toLowerCase() === 'v') throw new Error('Kip Agent does not paste the clipboard into a page: ask the person to paste it themselves.');
      if (await keyIntoSecret(t.id, a.keys)) throw new Error(SECRET_FIELD);
      await stillOn(t.id, a.host);
      await trustedKeys(t.id, a.keys);
      await new Promise((r) => setTimeout(r, 250));
      return { pressed: a.keys, now: tabLine(await chrome.tabs.get(t.id)) };
    }
    case 'scroll': {
      const t = await target(a.tabId);
      return inPage(t.id, pageScroll, [a.how || 'down', a.id ? String(a.id) : '']);
    }
    case 'screenshot': {
      const t = await target(a.tabId);
      if (!t.active) await chrome.tabs.update(t.id, { active: true });
      const data = await chrome.tabs.captureVisibleTab(t.windowId, { format: 'jpeg', quality: 70 });
      return { tabId: t.id, title: t.title, url: t.url, jpeg: data.replace(/^data:image\/jpeg;base64,/, '') };
    }
    // For the person watching in the app: never brings a tab to the front.
    case 'peek': {
      const t = await target(a.tabId);
      if (!t.active) return {};
      const data = await chrome.tabs.captureVisibleTab(t.windowId, { format: 'jpeg', quality: 60 });
      return { title: t.title, jpeg: data.replace(/^data:image\/jpeg;base64,/, '') };
    }
    default:
      throw new Error(`Unknown command ${cmd}`);
  }
}
