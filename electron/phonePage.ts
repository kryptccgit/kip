// The page a phone opens on this network (phone.ts). One file, no outside
// requests. The secret comes in the address's #fragment, is kept in the
// phone's storage, and is sent with every call.

export const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#050409">
<title>Kip</title>
<style>
  :root { color-scheme: dark; --bg:#050409; --card:#100d1a; --line:rgba(255,255,255,.08); --muted:rgba(255,255,255,.5); --purple:#a855f7; --amber:#fbbf24; --rose:#fb7185; --green:#34d399; }
  * { box-sizing: border-box; }
  body { margin:0; background: radial-gradient(120% 60% at 50% -10%, #2a1150 0%, var(--bg) 60%); color:#fff; font: 15px/1.4 "Chakra Petch", system-ui, -apple-system, "Segoe UI", sans-serif; min-height:100vh; padding: max(16px, env(safe-area-inset-top)) 14px 40px; }
  h1 { font-size: 20px; margin: 4px 2px 14px; letter-spacing: -.01em; }
  h1 b { background: linear-gradient(90deg,#6366f1,#a855f7,#ec4899); -webkit-background-clip:text; color:transparent; }
  h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .16em; color: var(--muted); margin: 22px 2px 8px; font-weight: 600; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 12px 14px; margin-bottom: 10px; }
  .ask { border-color: rgba(251,191,36,.35); background: rgba(251,191,36,.06); }
  .who { font-size: 12px; color: rgba(251,191,36,.9); }
  .title { font-weight: 600; margin-top: 3px; }
  pre { white-space: pre-wrap; word-break: break-all; background: rgba(0,0,0,.45); border-radius: 8px; padding: 8px; font-size: 12px; margin: 8px 0 0; max-height: 140px; overflow: auto; }
  .row { display:flex; gap:8px; margin-top: 10px; }
  button { font: inherit; font-weight: 600; border: 0; border-radius: 12px; padding: 11px 14px; color: #fff; flex: 1; }
  .yes { background: #059669; } .no { background: #e11d48; } .plain { background: rgba(255,255,255,.1); }
  button:disabled { opacity: .5; }
  .t { display:flex; gap:10px; align-items:flex-start; padding: 8px 2px; border-bottom: 1px solid var(--line); }
  .t:last-child { border-bottom: 0; }
  .t > div { min-width: 0; flex: 1; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub, .who, .title { overflow-wrap: anywhere; }
  .line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { width: 9px; height: 9px; border-radius: 50%; margin-top: 6px; flex: none; }
  .working { background: var(--purple); box-shadow: 0 0 10px var(--purple); } .needs { background: var(--amber); } .done { background: var(--green); } .failed { background: var(--rose); } .handling { background: var(--purple); }
  .sub { font-size: 12.5px; color: var(--muted); }
  .empty { color: var(--muted); font-size: 14px; padding: 4px 2px; }
  form { display:flex; gap:8px; }
  input { flex:1; font: inherit; background: rgba(0,0,0,.5); color:#fff; border:1px solid var(--line); border-radius: 12px; padding: 11px 12px; }
  .send { flex: none; background: linear-gradient(90deg,#6366f1,#a855f7,#ec4899); }
  .reply { white-space: pre-wrap; margin-top: 8px; font-size: 14px; }
  .err { color: var(--rose); font-size: 13px; margin: 8px 2px; }
  .t.tap { cursor: pointer; }
  .msg { padding: 9px 2px; border-bottom: 1px solid var(--line); white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; }
  .msg:last-child { border-bottom: 0; }
  .msg .w { display:block; font-size: 11px; text-transform: uppercase; letter-spacing: .14em; color: var(--muted); margin-bottom: 2px; }
  .msg.tool, .msg.note { color: var(--muted); font-size: 12.5px; }
  .back { flex: none; background: rgba(255,255,255,.1); padding: 8px 12px; }
  .head { display:flex; gap:10px; align-items:center; margin-bottom: 10px; }
  .head > div { min-width:0; flex:1; }
  .stop { flex: none; background: rgba(225,29,72,.8); }
  .foot { color: rgba(255,255,255,.3); font-size: 11px; margin: 24px 2px 0; }
</style>
</head>
<body>
<h1><b>Kip</b></h1>
<div id="err" class="err"></div>
<div id="view" hidden>
  <div class="head"><button class="back" id="back" type="button">Back</button><div><div class="name" id="vt"></div><div class="sub" id="vs"></div></div><button class="stop" id="vstop" type="button" hidden>Stop</button></div>
  <div class="card" id="vm"></div>
  <div class="card" id="vsend" hidden><form id="vf"><input id="vq" placeholder="Message this thread" autocomplete="off"><button class="send" type="submit">Send</button></form></div>
  <div class="sub" id="vlock" style="margin:0 2px"></div>
</div>
<div id="home">
<div id="asks"></div>
<h2>Threads</h2><div id="threads" class="card"></div>
<h2>Kip's list</h2><div id="tasks" class="card"></div>
<h2>Ask Kip</h2>
<div class="card">
  <form id="f"><input id="q" placeholder="Start something, or ask how it's going" autocomplete="off"><button class="send" type="submit">Send</button></form>
  <div id="kip" class="reply sub"></div>
</div>
</div>
<div class="foot">On your own network only. Close the page in Kip Agent's settings to turn it off.</div>
<script>
(function () {
  var m = /[#&]t=([^&]+)/.exec(location.hash);
  if (m) { localStorage.setItem('krypt.t', decodeURIComponent(m[1])); history.replaceState(null, '', location.pathname); }
  var token = localStorage.getItem('krypt.t') || '';
  var $ = function (id) { return document.getElementById(id); };
  // Bold, code, headings and a link's words. Escaped first: only these tags can come out of it.
  var fmt = function (s) {
    return esc(s).replace(/!?\\[([^\\]]*)\\]\\((?:&lt;.*?&gt;|[^)\\s]*)\\)/g, '$1').replace(/^#{1,6}\\s+(.*)$/gm, '<b>$1</b>').replace(/\\*\\*([^*\\n]+)\\*\\*/g, '<b>$1</b>').replace(/\x60{3}[^\\n\x60]*\\n?/g, '').replace(/\x60([^\x60\\n]+)\x60/g, '<code>$1</code>');
  };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function api(path, body) {
    return fetch(path, { method: body ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        if (r.status === 401) { stop(); throw new Error(OLD); }
        return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; });
      });
  }
  // A wrong secret: stop asking, or the page walks into the ten-minute lockout.
  var OLD = 'This link is old. Scan the new code.';
  var dead = false;
  function stop() {
    dead = true;
    localStorage.removeItem('krypt.t');
    token = '';
    Array.prototype.forEach.call(document.querySelectorAll('button, input'), function (el) { el.disabled = true; });
  }
  function render(s) {
    $('err').textContent = '';
    $('asks').innerHTML = s.asks.map(function (a, i) {
      var btns = a.kind === 'approval'
        ? '<div class="row"><button class="yes" data-i="' + i + '" data-v="1">Allow</button><button class="no" data-i="' + i + '" data-v="0">Deny</button></div>'
        : a.kind === 'checkpoint'
        ? '<div class="row"><button class="yes" data-i="' + i + '" data-v="1">Keep going</button><button class="plain" data-i="' + i + '" data-v="0">Stop here</button></div>'
        : '<div class="sub" style="margin-top:8px">Answer this one in Kip Agent.</div>';
      return '<div class="card ask"><div class="who">' + esc(a.thread) + (a.project ? ' &middot; ' + esc(a.project) : '') + '</div><div class="title">' + esc(a.title) + '</div>' + (a.detail && a.detail !== a.title ? '<pre>' + esc(a.detail) + '</pre>' : '') + (a.more ? '<div class="sub" style="margin-top:6px">This is longer than shown. Read all of it in Kip Agent before you allow it.</div>' : '') + btns + '</div>';
    }).join('');
    Array.prototype.forEach.call($('asks').querySelectorAll('button[data-i]'), function (b) {
      b.onclick = function () {
        var a = s.asks[+b.dataset.i];
        b.disabled = true;
        api('/api/decide', { tid: a.tid, itemId: a.itemId, kind: a.kind, allow: b.dataset.v === '1', go: b.dataset.v === '1' }).then(load, fail);
      };
    });
    $('threads').innerHTML = s.threads.length ? s.threads.map(function (t) {
      return '<div class="t' + (s.reach !== 'off' ? ' tap' : '') + '" data-tid="' + esc(t.id) + '"><span class="dot ' + t.status + '"></span><div><div class="name">' + esc(t.title) + '</div><div class="sub">' + esc(t.project) + ' &middot; ' + esc(t.agent) + '</div><div class="sub line">' + esc(t.line) + '</div></div></div>';
    }).join('') : '<div class="empty">Nothing running or recent.</div>';
    reach = s.reach || 'off';
    if (reach !== 'off') Array.prototype.forEach.call($('threads').querySelectorAll('.t[data-tid]'), function (el) { el.onclick = function () { show(el.dataset.tid); }; });
    $('tasks').innerHTML = s.tasks.length ? s.tasks.map(function (t) {
      return '<div class="t"><span class="dot ' + t.status + '"></span><div><div class="name">' + esc(t.title) + '</div><div class="sub">' + (t.status === 'needs' ? 'Needs you' : t.status === 'handling' ? 'Being handled' : 'Done') + (t.note ? ' &middot; ' + esc(t.note) : '') + '</div></div></div>';
    }).join('') : '<div class="empty">Nothing on the list.</div>';
    var k = s.kip || {};
    $('kip').innerHTML = k.running ? 'Kip is working on it…' : (k.asked && k.reply ? fmt(k.reply) : '');
  }
  function fail(e) { $('err').textContent = dead ? OLD : e.message || String(e); }
  // One thread: its last messages, and (when Kip Agent allows it) a box to write to it and a Stop button.
  var reach = 'off';
  var open = '';
  var WHO = { you: 'You', agent: 'Agent', tool: '', note: '' };
  var seen = '';
  function show(tid) {
    open = tid;
    seen = '';
    $('home').hidden = !!tid;
    $('view').hidden = !tid;
    $('err').textContent = '';
    if (tid) { $('vt').textContent = ''; $('vs').textContent = ''; $('vm').innerHTML = '<div class="empty">Loading…</div>'; loadThread(); }
    else load();
    window.scrollTo(0, 0);
  }
  function loadThread() {
    var tid = open;
    if (!tid || dead) return;
    api('/api/thread?tid=' + encodeURIComponent(tid)).then(function (t) {
      if (open !== tid) return;
      $('err').textContent = '';
      $('vt').textContent = t.title;
      $('vs').textContent = t.project + ' · ' + t.agent + (t.status === 'working' ? ' · working' : t.status === 'needs' ? ' · waiting for you' : t.status === 'failed' ? ' · failed' : '');
      var sig = t.items.length + ':' + (t.items.length ? t.items[t.items.length - 1].text.length : 0) + ':' + t.status;
      if (sig !== seen) {
        seen = sig;
        $('vm').innerHTML = t.items.length ? t.items.map(function (m) {
          return '<div class="msg ' + m.who + '">' + (WHO[m.who] ? '<span class="w">' + WHO[m.who] + '</span>' : '') + (m.who === 'agent' ? fmt(m.text) : esc(m.text)) + '</div>';
        }).join('') : '<div class="empty">Nothing here yet.</div>';
        window.scrollTo(0, document.body.scrollHeight);
      }
      var can = reach === 'full' && !t.locked;
      $('vsend').hidden = !can;
      $('vstop').hidden = !(reach === 'full' && t.status === 'working');
      $('vlock').textContent = reach === 'full' ? (t.locked || '') : 'Reading only. Messaging from the phone is a setting in Kip Agent.';
    }, fail);
  }
  $('back').onclick = function () { show(''); };
  $('vstop').onclick = function () { api('/api/stop', { tid: open }).then(loadThread, fail); };
  $('vf').onsubmit = function (e) {
    e.preventDefault();
    var v = $('vq').value.trim();
    if (!v || dead || !open) return;
    $('vq').value = '';
    api('/api/send', { tid: open, text: v }).then(loadThread, fail);
  };
  function load() {
    if (dead) return fail(new Error(OLD));
    if (!token) return fail(new Error('Open this page from the code in Kip Agent.'));
    if (open) return loadThread();
    api('/api/state').then(function (s) { if (!dead && !open) render(s); }, fail);
  }
  $('f').onsubmit = function (e) {
    e.preventDefault();
    var v = $('q').value.trim();
    if (!v || dead) return;
    $('q').value = '';
    $('kip').textContent = 'Sent.';
    api('/api/kip', { text: v }).then(load, fail);
  };
  load();
  var poll = setInterval(function () { if (dead) return clearInterval(poll); if (!document.hidden) load(); }, 3000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && !dead) load(); });
})();
</script>
</body>
</html>`;
