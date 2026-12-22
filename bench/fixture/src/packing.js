import { ValidationError } from './errors.js';

// Packs units into parcels of at most `maxGrams`, heaviest units first, each
// into the first parcel it fits in. A unit heavier than `maxGrams` travels
// alone. items: [{ sku, qty, weightGrams }].
export function packParcels(items, maxGrams) {
  if (!Number.isInteger(maxGrams) || maxGrams <= 0) throw new ValidationError('maxGrams must be a positive whole number');
  const units = [];
  for (const item of items) {
    if (!Number.isInteger(item.weightGrams) || item.weightGrams <= 0) {
      throw new ValidationError(`${item.sku}: weight must be a positive whole number of grams`);
    }
    for (let n = 0; n < item.qty; n++) units.push({ sku: item.sku, grams: item.weightGrams });
  }
  units.sort((a, b) => b.grams - a.grams || (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0));

  const parcels = [];
  for (const unit of units) {
    let parcel = parcels.find((p) => p.grams + unit.grams <= maxGrams);
    if (!parcel) {
      parcel = { grams: 0, contents: new Map() };
      parcels.push(parcel);
    }
    parcel.grams += unit.grams;
    parcel.contents.set(unit.sku, (parcel.contents.get(unit.sku) ?? 0) + 1);
  }
  return parcels.map((parcel) => ({
    grams: parcel.grams,
    items: [...parcel.contents].map(([sku, qty]) => ({ sku, qty })),
  }));
}

export function totalWeight(items) {
  let grams = 0;
  for (const item of items) grams += item.weightGrams * item.qty;
  return grams;
}
