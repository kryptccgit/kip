import { ValidationError } from './errors.js';
import { LRUCache } from './lru.js';
import { getZone } from './zones.js';
import { percentOf } from './money.js';
import { packParcels } from './packing.js';
import { addBusinessDays, isBusinessDay, addDays } from './dates.js';

const quotes = new LRUCache(500);

export function rateFor(zoneName, grams) {
  const zone = getZone(zoneName);
  if (!Number.isInteger(grams) || grams <= 0) throw new ValidationError(`bad parcel weight ${grams}`);
  for (const bracket of zone.brackets) {
    if (grams <= bracket.upTo) return bracket.cents;
  }
  const last = zone.brackets[zone.brackets.length - 1];
  return last.cents + zone.perKgOver * Math.ceil((grams - last.upTo) / 1000);
}

const quoteKey = (...parts) => parts.join('|');

export function quoteParcel(zoneName, grams, { express = false, multiplierBp = 15000 } = {}) {
  const bp = express ? multiplierBp : 10000;
  return quotes.getOrCompute(quoteKey(zoneName, grams, bp), () => percentOf(rateFor(zoneName, grams), bp));
}

// items: [{ sku, qty, weightGrams }]
export function quoteShipping(items, zoneName, { express = false, multiplierBp = 15000, maxParcelGrams = 10000 } = {}) {
  const parcels = packParcels(items, maxParcelGrams).map((parcel) => ({
    ...parcel,
    cents: quoteParcel(zoneName, parcel.grams, { express, multiplierBp }),
  }));
  return { parcels, cents: parcels.reduce((sum, parcel) => sum + parcel.cents, 0) };
}

export function clearQuoteCache() {
  quotes.clear();
}

// Parcels leave on the ship date if it is a business day, otherwise on the
// next one, and arrive after the zone's transit time in business days.
export function estimateDelivery(shipDate, zoneName, { express = false, holidays = [] } = {}) {
  const zone = getZone(zoneName);
  let leaves = shipDate;
  while (!isBusinessDay(leaves, holidays)) leaves = addDays(leaves, 1);
  return addBusinessDays(leaves, express ? zone.expressDays : zone.transitDays, holidays);
}
