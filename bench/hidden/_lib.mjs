// Shared by the hidden tests. PARCEL_ROOT is the project under test.
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

export const ROOT = process.env.PARCEL_ROOT;
if (!ROOT) throw new Error('PARCEL_ROOT is not set');

export const lib = await import(pathToFileURL(join(ROOT, 'src', 'index.js')).href);
export const BIN = join(ROOT, 'bin', 'parcel.js');

export const PRODUCTS = [
  { sku: 'MUG-01', name: 'Ceramic mug', priceCents: 1450, weightGrams: 350, category: 'housewares' },
  { sku: 'MUG-02', name: 'Travel mug', priceCents: 2400, weightGrams: 420, category: 'housewares' },
  { sku: 'CAST-01', name: 'Cast iron teapot', priceCents: 6499, weightGrams: 2000, category: 'housewares' },
  { sku: 'TEA-01', name: 'Breakfast tea, 100 g', priceCents: 899, weightGrams: 120, category: 'food' },
  { sku: 'TEA-02', name: 'Green tea, 250 g', priceCents: 1299, weightGrams: 270, category: 'food' },
  { sku: 'COF-01', name: 'Coffee beans, 1 kg', priceCents: 2499, weightGrams: 1000, category: 'food' },
  { sku: 'BAG-25', name: 'Bulk coffee beans, 2.5 kg', priceCents: 5499, weightGrams: 2500, category: 'food' },
  { sku: 'BK-01', name: 'A field guide to tea', priceCents: 2250, weightGrams: 650, category: 'books' },
  { sku: 'BK-02', name: 'Brewing at home', priceCents: 1875, weightGrams: 480, category: 'books' },
  { sku: 'TSH-01', name: 'T-shirt', priceCents: 1999, weightGrams: 220, category: 'clothing' },
  { sku: 'HOD-01', name: 'Hoodie', priceCents: 4999, weightGrams: 700, category: 'clothing' },
  { sku: 'KET-01', name: 'Electric kettle', priceCents: 5999, weightGrams: 1500, category: 'appliances' },
  { sku: 'GRN-01', name: 'Burr grinder', priceCents: 8999, weightGrams: 2500, category: 'appliances' },
  { sku: 'SCL-01', name: 'Kitchen scale', priceCents: 2999, weightGrams: 900, category: 'appliances' },
  { sku: 'FLT-01', name: 'Paper filters, 100', priceCents: 499, weightGrams: 180, category: 'supplies' },
  { sku: 'GFT-25', name: 'Gift card, $25', priceCents: 2500, weightGrams: 20, category: 'giftcard', taxable: false },
  { sku: 'W-1000', name: 'Widget', priceCents: 1000, weightGrams: 300, category: 'tools' },
  {
    sku: 'KIT-TEA',
    name: 'Tea starter kit',
    priceCents: 2999,
    category: 'bundle',
    components: [
      { sku: 'MUG-01', qty: 1 },
      { sku: 'TEA-01', qty: 2 },
    ],
  },
  {
    sku: 'KIT-BREW',
    name: "Home brewer's set",
    priceCents: 15999,
    category: 'bundle',
    components: [
      { sku: 'KET-01', qty: 1 },
      { sku: 'GRN-01', qty: 1 },
      { sku: 'COF-01', qty: 1 },
    ],
  },
];

export const SIMPLE_PRODUCTS = PRODUCTS.filter((p) => !p.components);

export const COUPONS = [
  { code: 'WELCOME10', rule: { type: 'percent', bp: 1000 } },
  { code: 'SPRING15', rule: { type: 'percent', bp: 1500 }, expires: '2026-05-31' },
  { code: 'FIVEOFF', rule: { type: 'fixed', cents: 500 }, minSubtotalCents: 3000 },
  { code: 'TEATIME', rule: { type: 'percent', bp: 2000, category: 'food' } },
  { code: 'MUG3FOR2', rule: { type: 'bogo', sku: 'MUG-01', buy: 2, get: 1 } },
  { code: 'VIP25', rule: { type: 'percent', bp: 2500 }, stackable: false },
  { code: 'WINTER5', rule: { type: 'fixed', cents: 500 }, expires: '2025-12-31' },
  { code: 'ZERO1', rule: { type: 'fixed', cents: 100 }, minSubtotalCents: 0 },
];

// A context for the library. The catalog leaves bundles out unless asked,
// so tasks that are not about bundles don't depend on them.
export function ctx({ bundles = false, ...extra } = {}) {
  return {
    catalog: new lib.Catalog(bundles ? PRODUCTS : SIMPLE_PRODUCTS),
    coupons: new lib.CouponBook(COUPONS),
    ...extra,
  };
}

let seq = 0;
export function order(fields = {}) {
  seq += 1;
  return lib.createOrder({
    id: `H-${seq}`,
    customer: 'Hidden Test',
    region: 'US-CA',
    placedOn: '2026-03-02',
    items: [{ sku: 'MUG-01', qty: 1 }],
    ...fields,
  });
}

export function walk(o, steps) {
  return steps.reduce((current, [event, today, reason]) => lib.transition(current, event, { today, reason }), o);
}

export function paid(fields = {}, steps = []) {
  const o = order(fields);
  return walk(o, [['reserve', o.placedOn], ['pay', o.placedOn], ...steps]);
}

// Writes files into a fresh temp folder; returns { dir, path(name), cleanup }.
export function scratch(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'parcel-hidden-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  return { dir, path: (name) => join(dir, name), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

// Runs the CLI with the hidden catalog and coupons.
export function cli(args, { bundles = false } = {}) {
  const box = scratch({ 'catalog.json': bundles ? PRODUCTS : SIMPLE_PRODUCTS, 'coupons.json': COUPONS });
  try {
    const result = spawnSync(process.execPath, [BIN, ...args, '--catalog', box.path('catalog.json'), '--coupons', box.path('coupons.json')], {
      encoding: 'utf8',
      timeout: 60000,
      cwd: ROOT,
    });
    return { code: result.status, out: result.stdout ?? '', err: result.stderr ?? '' };
  } finally {
    box.cleanup();
  }
}

// Plain JSON copy of an order, for writing order files.
export function plain(o) {
  return JSON.parse(JSON.stringify(o));
}
