import { ValidationError } from './errors.js';

// taxBp is the sales tax or VAT rate in basis points. `exempt` lists product
// categories that are not taxed in that region. `taxShipping` says whether the
// shipping charge is taxed as well.
const REGIONS = {
  'US-CA': { name: 'California', country: 'US', zone: 'domestic', taxBp: 725, taxShipping: false, exempt: ['food'] },
  'US-NY': { name: 'New York', country: 'US', zone: 'domestic', taxBp: 400, taxShipping: true, exempt: ['food', 'books'] },
  'US-TX': { name: 'Texas', country: 'US', zone: 'domestic', taxBp: 625, taxShipping: true, exempt: ['food'] },
  'US-WA': { name: 'Washington', country: 'US', zone: 'domestic', taxBp: 650, taxShipping: true, exempt: ['food'] },
  'US-OR': { name: 'Oregon', country: 'US', zone: 'domestic', taxBp: 0, taxShipping: false, exempt: [] },
  'CA-ON': { name: 'Ontario', country: 'CA', zone: 'canada', taxBp: 1300, taxShipping: true, exempt: ['food', 'books'] },
  'CA-QC': { name: 'Quebec', country: 'CA', zone: 'canada', taxBp: 1498, taxShipping: true, exempt: ['food'] },
  GB: { name: 'United Kingdom', country: 'GB', zone: 'europe', taxBp: 2000, taxShipping: true, exempt: ['books', 'food'] },
  DE: { name: 'Germany', country: 'DE', zone: 'europe', taxBp: 1900, taxShipping: true, exempt: [] },
  FR: { name: 'France', country: 'FR', zone: 'europe', taxBp: 2000, taxShipping: true, exempt: [] },
  AU: { name: 'Australia', country: 'AU', zone: 'pacific', taxBp: 1000, taxShipping: true, exempt: ['food'] },
};

export function normalizeRegion(code) {
  return String(code ?? '').trim().toUpperCase();
}

export function isRegion(code) {
  return Object.hasOwn(REGIONS, normalizeRegion(code));
}

export function getRegion(code) {
  const key = normalizeRegion(code);
  if (!Object.hasOwn(REGIONS, key)) throw new ValidationError(`unknown region: ${code}`);
  return { code: key, ...REGIONS[key] };
}

export function regionCodes() {
  return Object.keys(REGIONS);
}
