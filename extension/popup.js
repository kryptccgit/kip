// The extension's popup: paste the pairing code, see whether the app is connected, take the app back from another browser.
const $ = (id) => document.getElementById(id);
function show(s) {
  $('state').textContent = s.connected ? 'Connected to Kip Agent.' : !s.paired || s.refused ? 'Not paired.' : s.note ? 'Not connected.' : 'Paired, not connected.';
  $('state').className = s.connected ? 'state on' : 'state';
  $('note').hidden = !s.note;
  $('note').textContent = s.note || '';
  $('take').hidden = !s.replaced;
}
// What was wrong with the pasted code: stays over the regular status until the field changes or Save is pressed again.
let bad = '';
const refresh = () => chrome.runtime.sendMessage({ type: 'status' }).then((s) => show({ ...s, note: bad || s.note }));
$('code').oninput = () => {
  if (!bad) return;
  bad = '';
  void refresh();
};
$('save').onclick = async () => {
  const r = await chrome.runtime.sendMessage({ type: 'pair', code: $('code').value });
  bad = r.ok ? '' : r.note;
  if (!r.ok) return refresh();
  $('code').value = '';
  setTimeout(refresh, 800);
};
$('take').onclick = async () => {
  await chrome.runtime.sendMessage({ type: 'take' });
  setTimeout(refresh, 800);
};
refresh();
setInterval(refresh, 1500);
