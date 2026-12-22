import { fileURLToPath } from 'node:url';
import { loadCatalog, loadCoupons, createOrder, replay } from '../src/index.js';

export const dataFile = (name) => fileURLToPath(new URL(`../data/${name}`, import.meta.url));
export const exampleFile = (name) => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));

export function context(extra = {}) {
  return { catalog: loadCatalog(dataFile('catalog.json')), coupons: loadCoupons(dataFile('coupons.json')), ...extra };
}

let counter = 0;
export function order(fields = {}) {
  counter += 1;
  return createOrder({ id: `T-${counter}`, customer: 'Test Customer', region: 'US-CA', placedOn: '2026-03-02', items: [{ sku: 'MUG-01', qty: 1 }], ...fields });
}

// An order paid on the day it was placed, then taken through `steps`.
export function paidOrder(fields = {}, steps = []) {
  const fresh = order(fields);
  return replay(fresh, [['reserve', fresh.placedOn], ['pay', fresh.placedOn], ...steps]);
}
