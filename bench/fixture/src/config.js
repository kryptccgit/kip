import { readFileSync } from 'node:fs';
import { ConfigError } from './errors.js';
import { isDate } from './dates.js';
import { zoneNames } from './zones.js';

export const DEFAULTS = Object.freeze({
  currency: 'USD',
  returnDays: 30,
  holdExpiryDays: 5,
  holidays: [],
  cacheSize: 100,
  shipping: {
    freeOverCents: 10000,
    freeZones: ['domestic'],
    expressMultiplierBp: 15000,
    maxParcelGrams: 10000,
  },
  queue: {
    maxAttempts: 3,
    backoffMs: 1000,
  },
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function merge(base, over) {
  const out = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(base[key]) ? merge(base[key], value) : value;
  }
  return out;
}

function unknownKeys(defaults, given, prefix, problems) {
  for (const key of Object.keys(given)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (!Object.hasOwn(defaults, key)) {
      problems.push(`unknown setting ${path}`);
    } else if (isPlainObject(defaults[key]) && isPlainObject(given[key])) {
      unknownKeys(defaults[key], given[key], path, problems);
    }
  }
}

function wholeNumber(value, path, problems, min = 0) {
  if (!Number.isInteger(value) || value < min) {
    problems.push(`${path} must be a whole number of at least ${min}`);
  }
}

export function validateConfig(config) {
  const problems = [];
  if (!/^[A-Z]{3}$/.test(config.currency)) problems.push('currency must be a three-letter code');
  wholeNumber(config.returnDays, 'returnDays', problems);
  wholeNumber(config.holdExpiryDays, 'holdExpiryDays', problems, 1);
  wholeNumber(config.cacheSize, 'cacheSize', problems, 1);
  if (!Array.isArray(config.holidays)) {
    problems.push('holidays must be a list of dates');
  } else {
    for (const day of config.holidays) {
      if (!isDate(day)) problems.push(`holidays: ${JSON.stringify(day)} is not a date`);
    }
  }
  const { shipping, queue } = config;
  wholeNumber(shipping.freeOverCents, 'shipping.freeOverCents', problems);
  wholeNumber(shipping.expressMultiplierBp, 'shipping.expressMultiplierBp', problems, 10000);
  wholeNumber(shipping.maxParcelGrams, 'shipping.maxParcelGrams', problems, 1);
  if (!Array.isArray(shipping.freeZones)) {
    problems.push('shipping.freeZones must be a list of zones');
  } else {
    const known = zoneNames();
    for (const zone of shipping.freeZones) {
      if (!known.includes(zone)) problems.push(`shipping.freeZones: unknown zone ${zone}`);
    }
  }
  wholeNumber(queue.maxAttempts, 'queue.maxAttempts', problems, 1);
  wholeNumber(queue.backoffMs, 'queue.backoffMs', problems);
  return problems;
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

export function resolveConfig(overrides = {}) {
  if (!isPlainObject(overrides)) throw new ConfigError(['config must be an object']);
  const problems = [];
  unknownKeys(DEFAULTS, overrides, '', problems);
  const config = merge(structuredClone(DEFAULTS), overrides);
  problems.push(...validateConfig(config));
  if (problems.length > 0) throw new ConfigError(problems);
  return deepFreeze(config);
}

export function loadConfigFile(path) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new ConfigError([`cannot read ${path}: ${error.message}`]);
  }
  return resolveConfig(parsed);
}
