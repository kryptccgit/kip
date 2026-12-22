import { QueryError } from '../errors.js';
import { toCents } from '../money.js';
import { addBusinessDays, addDays, compareDates } from '../dates.js';
import { zoneFor } from '../zones.js';
import { parseQuery } from './parser.js';

// Field kinds decide which operators and values make sense.
const FIELDS = {
  id: { kind: 'text', read: (r) => r.id },
  customer: { kind: 'text', read: (r) => r.customer },
  region: { kind: 'text', read: (r) => r.region },
  zone: { kind: 'text', read: (r) => r.zone ?? zoneFor(r.region) },
  status: { kind: 'text', read: (r) => r.status },
  hold: { kind: 'text', read: (r) => r.hold?.reason ?? '' },
  sku: { kind: 'list', read: (r) => r.items.map((item) => item.sku) },
  coupon: { kind: 'list', read: (r) => r.coupons ?? [] },
  items: { kind: 'number', read: (r) => r.items.reduce((sum, item) => sum + item.qty, 0) },
  total: { kind: 'money', read: (r) => r.totalCents },
  placed: { kind: 'date', read: (r) => r.placedOn },
};

export const FIELD_NAMES = Object.keys(FIELDS);

const ORDERING = new Set(['>', '>=', '<', '<=']);

function textOf(token) {
  if (token.type === 'relative') throw new QueryError(`a relative date only works with dates`, { pos: token.pos });
  return String(token.text ?? token.value);
}

function compareWith(op, diff) {
  switch (op) {
    case '=':
      return diff === 0;
    case '!=':
      return diff !== 0;
    case '>':
      return diff > 0;
    case '>=':
      return diff >= 0;
    case '<':
      return diff < 0;
    default:
      return diff <= 0;
  }
}

function resolveDate(token, ctx) {
  if (token.type === 'date') return token.value;
  if (!ctx.today) throw new QueryError('relative dates need a "today"', { pos: token.pos });
  const { amount, unit } = token.value;
  return unit === 'bd' ? addBusinessDays(ctx.today, amount, ctx.holidays ?? []) : addDays(ctx.today, amount);
}

// Builds a test for one comparison. Values are checked here, once, so a bad
// query fails before it touches any order.
function comparison(field, op, token) {
  const spec = FIELDS[field];
  if (!spec) throw new QueryError(`unknown field ${field}; try one of ${FIELD_NAMES.join(', ')}`, { pos: token.pos });
  const { kind, read } = spec;

  if (kind === 'text' || kind === 'list') {
    if (ORDERING.has(op)) throw new QueryError(`${field} can't be compared with ${op}`, { pos: token.pos });
    const wanted = textOf(token).toLowerCase();
    const match = (value) => {
      const have = String(value ?? '').toLowerCase();
      return op === '~' ? have.includes(wanted) : have === wanted;
    };
    if (kind === 'list') {
      return op === '!=' ? (r) => !read(r).some(match) : (r) => read(r).some(match);
    }
    return op === '!=' ? (r) => !match(read(r)) : (r) => match(read(r));
  }

  if (op === '~') throw new QueryError(`${field} can't be searched with ~`, { pos: token.pos });

  if (kind === 'date') {
    if (token.type !== 'date' && token.type !== 'relative') throw new QueryError(`${field} needs a date like 2026-03-01`, { pos: token.pos });
    return (r, ctx) => compareWith(op, compareDates(read(r), resolveDate(token, ctx)));
  }

  if (token.type !== 'number') throw new QueryError(`${field} needs a number`, { pos: token.pos });
  const wanted = kind === 'money' ? toCents(token.text) : token.value;
  return (r) => {
    const have = read(r);
    return have != null && compareWith(op, have - wanted);
  };
}

function build(node) {
  switch (node.type) {
    case 'and': {
      const left = build(node.left);
      const right = build(node.right);
      return (r, ctx) => left(r, ctx) && right(r, ctx);
    }
    case 'or': {
      const left = build(node.left);
      const right = build(node.right);
      return (r, ctx) => left(r, ctx) || right(r, ctx);
    }
    case 'not': {
      const operand = build(node.operand);
      return (r, ctx) => !operand(r, ctx);
    }
    case 'in': {
      const tests = node.values.map((token) => comparison(node.field, '=', token));
      return (r, ctx) => tests.some((test) => test(r, ctx));
    }
    default:
      return comparison(node.field, node.op, node.value);
  }
}

// Compiles a query into { ast, test(record, ctx) }. ctx: { today, holidays }.
export function compileQuery(source) {
  const ast = parseQuery(source);
  const test = build(ast);
  return { source, ast, test: (record, ctx = {}) => test(record, ctx) };
}
