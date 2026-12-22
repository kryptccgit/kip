#!/usr/bin/env node
import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  ParcelError,
  resolveConfig,
  loadConfigFile,
  loadCatalog,
  loadCoupons,
  loadOrders,
  loadStock,
  priceOrder,
  monthlyReport,
  renderReport,
  OrderStore,
  importOrders,
  exportOrders,
  Inventory,
  reserveBatch,
  heldOrders,
  holdAge,
  expireHolds,
  renderTable,
  formatCents,
  isDate,
} from '../src/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BOOLEAN_FLAGS = new Set(['express', 'expire', 'help']);

const USAGE = `usage: parcel <command> [options]

commands:
  quote <order.json> [--express]        price an order (or every order in a list)
  report --orders <file>                monthly sales report
         [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--format table|json]
  search <query> --orders <file>        find orders, e.g. "status = shipped and total > 100"
         [--today YYYY-MM-DD] [--format table|json]
  import <file.csv> [--out <file>]      read orders from CSV
  export --orders <file>                write orders as CSV
  reserve --orders <file> --stock <file> [--today YYYY-MM-DD]
  holds --orders <file> [--today YYYY-MM-DD] [--expire]

every command also takes --config <file>, --catalog <file>, --coupons <file>
`;

class UsageError extends Error {}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const [name, inline] = arg.slice(2).split(/=(.*)/s);
    if (BOOLEAN_FLAGS.has(name)) {
      flags[name] = true;
    } else if (inline !== undefined) {
      flags[name] = inline;
    } else {
      if (i + 1 >= argv.length) throw new UsageError(`--${name} needs a value`);
      flags[name] = argv[++i];
    }
  }
  return { positional, flags };
}

function today(flags) {
  const value = flags.today ?? new Date().toISOString().slice(0, 10);
  if (!isDate(value)) throw new UsageError(`--today must be a date like 2026-03-01`);
  return value;
}

function outputFormat(flags) {
  const format = flags.format ?? 'table';
  if (format !== 'table' && format !== 'json') throw new UsageError(`--format must be table or json, not ${format}`);
  return format;
}

function context(flags) {
  return {
    config: flags.config ? loadConfigFile(flags.config) : resolveConfig(),
    catalog: loadCatalog(flags.catalog ?? join(ROOT, 'data', 'catalog.json')),
    coupons: loadCoupons(flags.coupons ?? join(ROOT, 'data', 'coupons.json')),
  };
}

function need(flags, name) {
  if (!flags[name]) throw new UsageError(`--${name} is required`);
  return flags[name];
}

async function quote({ positional, flags }, ctx) {
  if (!positional[0]) throw new UsageError('quote needs an order file');
  const out = [];
  for (const order of loadOrders(positional[0])) {
    if (flags.express) order.express = true;
    const priced = await priceOrder(order, ctx);
    out.push(`Order ${order.id} (${priced.region}, ${priced.zone})`);
    out.push(
      renderTable(
        ['sku', 'qty', 'unit', 'discount', 'net', 'tax'],
        priced.lines.map((line) => [line.sku, String(line.qty), formatCents(line.unitCents), formatCents(-line.discountCents), formatCents(line.netCents), formatCents(line.taxCents)]),
        { align: 'right', firstLeft: true },
      ),
    );
    const parcels = priced.parcels.length === 1 ? '1 parcel' : `${priced.parcels.length} parcels`;
    out.push(`subtotal  ${formatCents(priced.subtotalCents)}`);
    out.push(`discount  ${formatCents(-priced.discountCents)}`);
    out.push(`shipping  ${formatCents(priced.shippingCents)} (${parcels}${order.express ? ', express' : ''})`);
    out.push(`tax       ${formatCents(priced.taxCents)}`);
    out.push(`total     ${formatCents(priced.totalCents)}`);
    for (const { code, reason } of priced.coupons.rejected) out.push(`coupon ${code} not applied: ${reason}`);
    out.push('');
  }
  return out.join('\n');
}

async function report({ flags }, ctx) {
  const format = outputFormat(flags);
  const orders = loadOrders(need(flags, 'orders'));
  const result = await monthlyReport(orders, ctx, { since: flags.since, until: flags.until });
  return format === 'json' ? JSON.stringify(result, null, 2) + '\n' : renderReport(result);
}

async function search({ positional, flags }, ctx) {
  if (!positional[0]) throw new UsageError('search needs a query');
  const format = outputFormat(flags);
  const store = new OrderStore({ cacheSize: ctx.config.cacheSize });
  for (const order of loadOrders(need(flags, 'orders'))) {
    const priced = await priceOrder(order, ctx);
    store.add({ ...order, totalCents: priced.totalCents, zone: priced.zone });
  }
  const found = store.search(positional[0], { today: today(flags), holidays: ctx.config.holidays });
  if (format === 'json') return JSON.stringify(found, null, 2) + '\n';
  const rows = found.map((order) => [order.id, order.customer, order.region, order.status, order.placedOn, formatCents(order.totalCents)]);
  return `${renderTable(['id', 'customer', 'region', 'status', 'placed', 'total'], rows)}\n${found.length} found\n`;
}

async function importCommand({ positional, flags }, ctx) {
  if (!positional[0]) throw new UsageError('import needs a CSV file');
  const { orders, errors } = await importOrders(readFileSync(positional[0], 'utf8'), ctx);
  if (flags.out) writeFileSync(flags.out, JSON.stringify(orders, null, 2) + '\n');
  const lines = [`imported ${orders.length} orders`];
  for (const error of errors) lines.push(`line ${error.line}: ${error.message}`);
  return lines.join('\n') + '\n';
}

async function exportCommand({ flags }, ctx) {
  return exportOrders(loadOrders(need(flags, 'orders')), ctx);
}

async function reserve({ flags }, ctx) {
  const orders = loadOrders(need(flags, 'orders'));
  const inventory = new Inventory(loadStock(need(flags, 'stock')));
  const { reserved, failed } = await reserveBatch(orders, { inventory, catalog: ctx.catalog, today: today(flags) });
  const lines = reserved.map((order) => `reserved ${order.id}`);
  for (const { id, reason } of failed) lines.push(`failed ${id}: ${reason}`);
  const stock = Object.entries(inventory.snapshot()).map(([sku, s]) => [sku, String(s.onHand), String(s.available)]);
  lines.push('', renderTable(['sku', 'on hand', 'available'], stock, { align: 'right', firstLeft: true }));
  return lines.join('\n') + '\n';
}

async function holds({ flags }, ctx) {
  const day = today(flags);
  let orders = loadOrders(need(flags, 'orders'));
  const lines = [];
  if (flags.expire) {
    const before = new Map(orders.map((order) => [order.id, order.status]));
    orders = expireHolds(orders, { today: day, config: ctx.config });
    for (const order of orders) {
      if (before.get(order.id) === 'held' && order.status !== 'held') lines.push(`expired\t${order.id}`);
    }
  }
  for (const order of heldOrders(orders)) {
    lines.push([order.id, order.hold.since, holdAge(order, { today: day, holidays: ctx.config.holidays }), order.hold.reason].join('\t'));
  }
  return lines.length > 0 ? lines.join('\n') + '\n' : '';
}

const COMMANDS = { quote, report, search, import: importCommand, export: exportCommand, reserve, holds };

export async function main(argv) {
  const args = parseArgs(argv);
  const [name, ...rest] = args.positional;
  if (!name || args.flags.help) return { code: name ? 0 : 2, out: USAGE };
  const command = COMMANDS[name];
  if (!command) throw new UsageError(`unknown command ${name}`);
  return { code: 0, out: await command({ positional: rest, flags: args.flags }, context(args.flags)) };
}

main(process.argv.slice(2)).then(
  ({ code, out }) => {
    process.stdout.write(out);
    process.exitCode = code;
  },
  (error) => {
    if (error instanceof UsageError) {
      process.stderr.write(`parcel: ${error.message}\n\n${USAGE}`);
      process.exitCode = 2;
    } else if (error instanceof ParcelError) {
      process.stderr.write(`parcel: ${error.message}\n`);
      process.exitCode = 1;
    } else {
      throw error;
    }
  },
);
