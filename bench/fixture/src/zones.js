import { ValidationError } from './errors.js';
import { getRegion } from './regions.js';

// Rate cards per shipping zone. A parcel pays the first bracket whose `upTo`
// (grams, inclusive) it fits in. Heavier parcels pay the last bracket plus
// `perKgOver` for every started kilogram above it. See docs/rates.md.
const ZONES = {
  domestic: {
    transitDays: 3,
    expressDays: 1,
    brackets: [
      { upTo: 500, cents: 599 },
      { upTo: 2000, cents: 899 },
      { upTo: 5000, cents: 1299 },
      { upTo: 10000, cents: 1899 },
    ],
    perKgOver: 250,
  },
  canada: {
    transitDays: 6,
    expressDays: 3,
    brackets: [
      { upTo: 500, cents: 1299 },
      { upTo: 2000, cents: 1899 },
      { upTo: 5000, cents: 2899 },
      { upTo: 10000, cents: 3999 },
    ],
    perKgOver: 450,
  },
  europe: {
    transitDays: 8,
    expressDays: 4,
    brackets: [
      { upTo: 500, cents: 1499 },
      { upTo: 2000, cents: 2299 },
      { upTo: 5000, cents: 3499 },
      { upTo: 10000, cents: 4999 },
    ],
    perKgOver: 600,
  },
  pacific: {
    transitDays: 10,
    expressDays: 5,
    brackets: [
      { upTo: 500, cents: 1799 },
      { upTo: 2000, cents: 2799 },
      { upTo: 5000, cents: 4299 },
      { upTo: 10000, cents: 5999 },
    ],
    perKgOver: 700,
  },
};

export function getZone(name) {
  if (!Object.hasOwn(ZONES, name)) throw new ValidationError(`unknown zone: ${name}`);
  return { name, ...ZONES[name] };
}

export function zoneNames() {
  return Object.keys(ZONES);
}

export function zoneFor(regionCode) {
  return getRegion(regionCode).zone;
}
