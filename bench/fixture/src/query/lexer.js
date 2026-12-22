import { QueryError } from '../errors.js';
import { isDate } from '../dates.js';

const KEYWORDS = new Set(['and', 'or', 'not', 'in']);
const OPERATORS = ['!=', '>=', '<=', '=', '>', '<', '~'];
const BARE = /[A-Za-z0-9_.:$-]/;

function classify(text, pos) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    if (!isDate(text)) throw new QueryError(`not a date: ${text}`, { pos });
    return { type: 'date', value: text, pos };
  }
  const relative = /^-(\d+)(d|bd)$/.exec(text);
  if (relative) return { type: 'relative', value: { amount: -Number(relative[1]), unit: relative[2] }, pos };
  if (/^-?\d+(\.\d+)?$/.test(text)) return { type: 'number', value: Number(text), text, pos };
  if (KEYWORDS.has(text.toLowerCase())) return { type: 'keyword', value: text.toLowerCase(), pos };
  return { type: 'word', value: text, pos };
}

export function tokenize(source) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: ch === '(' ? 'lparen' : 'rparen', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const start = i;
      let value = '';
      i += 1;
      while (i < source.length && source[i] !== ch) {
        if (source[i] === '\\' && i + 1 < source.length) i += 1;
        value += source[i];
        i += 1;
      }
      if (i >= source.length) throw new QueryError(`unterminated string at ${start}`, { pos: start });
      i += 1;
      tokens.push({ type: 'string', value, pos: start });
      continue;
    }
    const op = OPERATORS.find((candidate) => source.startsWith(candidate, i));
    if (op) {
      tokens.push({ type: 'op', value: op, pos: i });
      i += op.length;
      continue;
    }
    if (BARE.test(ch)) {
      const start = i;
      while (i < source.length && BARE.test(source[i])) i += 1;
      tokens.push(classify(source.slice(start, i), start));
      continue;
    }
    throw new QueryError(`unexpected character ${JSON.stringify(ch)} at ${i}`, { pos: i });
  }
  tokens.push({ type: 'end', value: null, pos: source.length });
  return tokens;
}
