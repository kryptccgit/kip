// Widgets a person or Kip writes themselves (the 'made' type): a small web page in a box. It runs in a frame of its own
// process and origin (electron/widgets.ts, src/home/widgets/made.tsx) and reaches nothing: no files, no keys, nothing of
// the app, and no network until the person allows the hosts it names. What it keeps is its own (`data`).

export const MAX_CODE = 20_000;
export const MAX_DATA = 20_000;
export const MAX_HOSTS = 5;

const HOST = /^(?=.{4,100}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,30}[a-z0-9]$/;
/** Names that mean something on the person's own network. */
const NEAR = /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|private|arpa|ts\.net|test|example|invalid)$/;
/** Web hosts a widget may ask for: real names only, never an address or something on the person's own network. */
export const cleanHosts = (raw: unknown): string[] =>
  [...new Set((Array.isArray(raw) ? raw : []).map((h) => (typeof h === 'string' ? h.trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/.*$/, '') : '')).filter((h) => HOST.test(h) && !NEAR.test(h)))].slice(0, MAX_HOSTS);

/** What the frame may load. The page itself is inside; everything else is refused unless a host was allowed. */
export function policy(hosts: readonly string[]): string {
  const from = hosts.map((h) => `https://${h}`).join(' ');
  const also = from ? ` ${from}` : '';
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    `img-src data: blob:${also}`,
    'font-src data:',
    'media-src data: blob:',
    `connect-src ${from || "'none'"}`,
    "webrtc 'block'",
    "base-uri 'none'",
    "form-action 'none'",
    'sandbox allow-scripts',
  ].join('; ');
}

/** First in the page: the look, what it kept, and the few things it may ask of the app. Errors are handed up. */
const BRIDGE = `(()=>{
const up=(m)=>{try{parent.postMessage({kipWidget:1,...m},'*')}catch{}};
const errs=(window.__kipErrors=[]);const bad=(t)=>{t=String(t).slice(0,300);if(errs.length<8&&!errs.includes(t)){errs.push(t);up({error:t})}};
addEventListener('error',(e)=>bad(e.message+(e.lineno?' (line '+e.lineno+')':'')));
addEventListener('unhandledrejection',(e)=>bad(e.reason&&e.reason.message||e.reason));
addEventListener('securitypolicyviolation',(e)=>bad('Not allowed to load '+(e.blockedURI||'that')+' ('+e.effectiveDirective+')'));
for(const k of ['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel','WebTransport'])try{Object.defineProperty(window,k,{value:undefined})}catch{}
let start={};try{start=JSON.parse(decodeURIComponent(location.hash.slice(1)))||{}}catch{}
const look=(v)=>{for(const k in v||{})if(/^--[a-z0-9-]+$/.test(k))document.documentElement.style.setProperty(k,v[k]);if(v&&v['--scheme'])document.documentElement.style.colorScheme=v['--scheme']};
look(start.look);
let data=null;try{data=start.data?JSON.parse(start.data):null}catch{}
window.kip=Object.freeze({get data(){return data},save(v){const t=JSON.stringify(v===undefined?null:v);if(t.length>${MAX_DATA}){bad('kip.save: more than ${MAX_DATA} characters');return false}data=JSON.parse(t);up({save:t});return true},open(u){up({open:String(u).slice(0,2000)})}});
addEventListener('message',(e)=>{if(e.source!==parent||!e.data||e.data.kipApp!==1)return;if(e.data.ping)up({pong:e.data.ping});if(e.data.look)look(e.data.look)});
addEventListener('keydown',(e)=>{if(e.key==='Escape')up({leave:1})});
addEventListener('DOMContentLoaded',()=>up({ready:1}));
})()`;
const BASE = 'html,body{margin:0;height:100%;background:transparent;color:var(--ink);font:14px/1.4 var(--font,system-ui)}*{box-sizing:border-box}body{overflow:auto;padding:4px}button,input,select,textarea{font:inherit;color:inherit}::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--ink) 12%,transparent);border-radius:8px}';

export const pageOf = (code: string): string => `<!doctype html><html><head><meta charset="utf-8"><script>${BRIDGE}</script><style>${BASE}</style></head><body>${code}</body></html>`;

/** What Kip is told before he writes one. */
export const WIDGET_GUIDE = `html is the body of a small page: markup, <style> and <script>, all inline, at most ${MAX_CODE} characters. No outside scripts, fonts or styles. It has CSS variables that follow the user's look: --ink (text), --muted, --accent, --accent2, --accent3, --panel, --font; the background is see-through, so never paint a full background and never assume dark or light. Size to the box (100%, flex, container units), nothing cut off. window.kip: data (what was saved last, or null), save(value) (JSON, up to ${MAX_DATA} characters, kept with the widget; save when something changes, not on a timer), open(url) (asks the user, then opens their browser). It cannot reach the app, files, keys or other widgets. localStorage does not work. For figures from the web name the hosts in online: the user allows them on the widget first, so until then show a short line, and handle a failed fetch. No alert, prompt or confirm.`;
