import { QueryError } from '../errors.js';
import { tokenize } from './lexer.js';

const BINDING = { or: 1, and: 2 };
const VALUE_TYPES = new Set(['word', 'string', 'number', 'date', 'relative']);

class Parser {
  constructor(source) {
    this.source = source;
    this.tokens = tokenize(source);
    this.at = 0;
  }

  peek() {
    return this.tokens[this.at];
  }

  next() {
    return this.tokens[this.at++];
  }

  fail(message, token = this.peek()) {
    throw new QueryError(`${message} at position ${token.pos} in: ${this.source}`, { pos: token.pos });
  }

  expect(type, what) {
    const token = this.peek();
    if (token.type !== type) this.fail(`expected ${what}`);
    return this.next();
  }

  parse() {
    if (this.peek().type === 'end') this.fail('empty query');
    const tree = this.expression(0);
    if (this.peek().type !== 'end') this.fail(`unexpected ${JSON.stringify(this.peek().value)}`);
    return tree;
  }

  expression(minBinding) {
    let left = this.unary();
    for (;;) {
      const token = this.peek();
      const binding = token.type === 'keyword' ? BINDING[token.value] : undefined;
      if (binding === undefined || binding < minBinding) return left;
      this.next();
      const right = this.expression(binding + 1);
      left = { type: token.value, left, right };
    }
  }

  unary() {
    const token = this.peek();
    if (token.type === 'keyword' && token.value === 'not') {
      this.next();
      return { type: 'not', operand: this.unary() };
    }
    if (token.type === 'lparen') {
      this.next();
      const inner = this.expression(0);
      this.expect('rparen', '")"');
      return inner;
    }
    return this.comparison();
  }

  value() {
    const token = this.peek();
    if (!VALUE_TYPES.has(token.type)) this.fail('expected a value');
    return this.next();
  }

  comparison() {
    const fieldToken = this.peek();
    if (fieldToken.type !== 'word') this.fail('expected a field name');
    this.next();
    const field = fieldToken.value.toLowerCase();
    const token = this.peek();
    if (token.type === 'keyword' && token.value === 'in') {
      this.next();
      this.expect('lparen', '"(" after in');
      const values = [this.value()];
      while (this.peek().type === 'comma') {
        this.next();
        values.push(this.value());
      }
      this.expect('rparen', '")"');
      return { type: 'in', field, values };
    }
    if (token.type !== 'op') this.fail(`expected an operator after ${field}`);
    this.next();
    return { type: 'compare', field, op: token.value, value: this.value() };
  }
}

export function parseQuery(source) {
  if (typeof source !== 'string') throw new QueryError('query must be a string', { pos: 0 });
  return new Parser(source).parse();
}
