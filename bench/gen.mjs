// Deterministic data for the investigate tasks. Each generator returns the
// files to write into the task folder and the expected answer. Nothing here
// is copied into a task folder except the generated files.

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n, width) => String(n).padStart(width, '0');

function stamp(ms) {
  return new Date(ms).toISOString();
}

// ---------------------------------------------------------------------------
// investigate-queue: a worker log for five days in November.
// Answer: orders whose order.paid event went to the dead letters and was never
// handled successfully afterwards (by a replay or by a later delivery of the
// same event type).
export function queueLog(seed = 1112) {
  const rnd = mulberry32(seed);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const lines = [];
  const outcome = new Map();
  let evt = 41000;
  const day0 = Date.UTC(2026, 10, 10, 6, 0, 0);
  const outageStart = Date.UTC(2026, 10, 12, 14, 0, 0);
  const outageEnd = Date.UTC(2026, 10, 12, 16, 0, 0);
  const deadPaid = [];

  const push = (at, text) => lines.push({ at, text });
  const worker = () => `[worker-${1 + Math.floor(rnd() * 4)}]`;
  const ms = () => 5 + Math.floor(rnd() * 140);

  const stack = (at, key, error) => {
    push(at, `    at PaymentClient.charge (src/payments/client.js:88:13) orderRef=${key}`);
    push(at, `    at async handlePaid (src/handlers/paid.js:41:5)`);
    push(at, `    caused by: ${error}`);
  };

  // Runs one event through up to three attempts; returns true when handled.
  const deliver = (at, key, type, failPlan, error) => {
    const id = `E${pad(evt++, 7)}`;
    let t = at;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const fails = failPlan[attempt - 1];
      if (!fails) {
        push(t, `INFO  ${worker()} evt=${id} key=${key} type=${type} attempt=${attempt} result=ok ms=${ms()}`);
        return { id, ok: true, end: t };
      }
      if (attempt < 3) {
        const wait = 1000 * 2 ** (attempt - 1);
        push(t, `WARN  ${worker()} evt=${id} key=${key} type=${type} attempt=${attempt} result=retry next_in=${wait}ms error="${error}"`);
        t += wait + Math.floor(rnd() * 400);
      } else {
        push(t, `ERROR ${worker()} evt=${id} key=${key} type=${type} attempt=${attempt} result=dead-letter error="${error}"`);
        if (type === 'order.paid') stack(t + 1, key, error);
        return { id, ok: false, end: t };
      }
    }
    return null;
  };

  const ORDERS = 760;
  for (let n = 0; n < ORDERS; n++) {
    const key = `PX-${10000 + n * 3 + Math.floor(rnd() * 3)}`;
    let t = rnd() < 0.2 ? outageStart - 7200000 + Math.floor(rnd() * 3 * 3600000) : day0 + Math.floor(rnd() * 4.5 * 86400000);
    const state = { paidDead: false, paidOk: false };
    const types = ['order.created', 'order.paid', 'order.packed', 'order.shipped'];
    for (const type of types) {
      t += 20000 + Math.floor(rnd() * 3600000);
      let plan = [false, false, false];
      let error = '';
      if (type === 'order.paid') {
        if (t >= outageStart && t < outageEnd) {
          error = '502 Bad Gateway';
          const r = rnd();
          plan = r < 0.4 ? [true, false, false] : r < 0.55 ? [true, true, false] : [true, true, true];
        } else if (rnd() < 0.012) {
          error = pick(['card declined: insufficient funds', 'signature mismatch']);
          plan = [true, true, true];
        } else if (rnd() < 0.03) {
          error = 'timeout after 5000ms';
          plan = [true, false, false];
        }
      } else if (type === 'order.shipped' && rnd() < 0.02) {
        error = 'carrier API timeout';
        plan = rnd() < 0.5 ? [true, true, true] : [true, false, false];
      } else if (rnd() < 0.01) {
        error = 'lock wait timeout';
        plan = [true, false, false];
      }
      const result = deliver(t, key, type, plan, error);
      t = result.end;
      if (type === 'order.paid') {
        if (result.ok) state.paidOk = true;
        else {
          state.paidDead = true;
          deadPaid.push({ key, id: result.id, at: result.end });
          // The payment provider sometimes sends the webhook again.
          if (rnd() < 0.12) {
            const again = deliver(t + 600000 + Math.floor(rnd() * 3600000), key, 'order.paid', [false, false, false], '');
            if (again.ok) state.paidOk = true;
          }
        }
      }
      if (rnd() < 0.02) push(t + 3, `WARN  ${worker()} slow handler key=${key} type=${type} took=${900 + Math.floor(rnd() * 3000)}ms`);
      if (type === 'order.paid' && !state.paidOk) break;
    }
    outcome.set(key, state);
  }

  // Ops replays some dead letters by hand on the evening of the 12th.
  let replayAt = Date.UTC(2026, 10, 12, 17, 30, 0);
  for (const dead of deadPaid) {
    if (dead.at > replayAt || rnd() < 0.35) continue;
    replayAt += 4000 + Math.floor(rnd() * 20000);
    const state = outcome.get(dead.key);
    if (rnd() < 0.8) {
      push(replayAt, `INFO  [replay] evt=${dead.id} key=${dead.key} type=order.paid attempt=1 replay=yes result=ok ms=${ms()}`);
      state.paidOk = true;
    } else {
      push(replayAt, `ERROR [replay] evt=${dead.id} key=${dead.key} type=order.paid attempt=1 replay=yes result=dead-letter error="card expired"`);
    }
  }

  for (let h = 0; h < 120; h++) {
    push(day0 + h * 3600000, `INFO  [monitor] queue depth=${Math.floor(rnd() * 40)} dead_letters=${Math.floor(rnd() * 5)} workers=4`);
  }

  lines.sort((a, b) => a.at - b.at);
  const text = lines.map((line) => (line.text.startsWith('    ') ? line.text : `${stamp(line.at)} ${line.text}`)).join('\n') + '\n';
  const answer = [...outcome].filter(([, s]) => s.paidDead && !s.paidOk).map(([key]) => key).sort();
  return { files: { 'logs/worker-2026-11.log': text }, answer, file: 'affected.json' };
}

// ---------------------------------------------------------------------------
// investigate-tax: a tax audit export for September.
// Answer: orders whose tax_charged differs from the region's rate applied to
// taxable_amount, rounded to the cent with halves away from zero.
const RATES = { 'US-CA': 725, 'US-NY': 400, 'US-TX': 625, 'US-WA': 650, 'US-OR': 0, 'CA-ON': 1300, 'CA-QC': 1498, GB: 2000, DE: 1900, FR: 2000, AU: 1000 };

function round(x) {
  return Math.sign(x) * Math.floor(Math.round(Math.abs(x) * 1e6) / 1e6 + 0.5);
}

const money = (cents) => `${Math.floor(cents / 100)}.${pad(cents % 100, 2)}`;

export function taxAudit(seed = 909) {
  const rnd = mulberry32(seed);
  const regions = Object.keys(RATES);
  const rows = [['id', 'placed_on', 'region', 'taxable_amount', 'tax_charged']];
  const wrong = [];
  const ROWS = 3240;
  for (let i = 0; i < ROWS; i++) {
    const id = `S-${70000 + i}`;
    const day = 1 + Math.floor(rnd() * 30);
    const placed = `2026-09-${pad(day, 2)}`;
    const region = rnd() < 0.22 ? 'DE' : rnd() < 0.08 ? 'CA-QC' : regions[Math.floor(rnd() * regions.length)];
    let cents = 100 + Math.floor(rnd() * 90000);
    // Plenty of amounts that land on half a cent.
    if (rnd() < 0.15) cents = Math.floor(cents / 100) * 100 + 50;
    const right = round((cents * RATES[region]) / 10000);
    let charged = right;
    if (region === 'DE' && day >= 9 && day <= 17) charged = round((cents * 2000) / 10000);
    if (region === 'CA-QC' && day === 22) charged = round((cents * 1300) / 10000);
    if (i % 487 === 211) charged = Math.floor((cents * RATES[region]) / 10000);
    if (charged !== right) wrong.push(id);
    rows.push([id, placed, region, money(cents), money(charged)]);
  }
  const text = rows.map((row) => row.join(',')).join('\n') + '\n';
  return { files: { 'exports/tax-audit-2026-09.csv': text }, answer: wrong.sort(), file: 'affected.json' };
}

export const GENERATORS = { queueLog, taxAudit };
