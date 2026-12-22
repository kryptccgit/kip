# Shipping rates

Prices per parcel, by zone. A parcel pays the first bracket it fits in; the
limits are inclusive, so a parcel of exactly 500 g pays the "up to 500 g"
price.

| zone     | up to 500 g | up to 2 kg | up to 5 kg | up to 10 kg | each started kg over 10 kg |
|----------|-------------|------------|------------|-------------|----------------------------|
| domestic | $5.99       | $8.99      | $12.99     | $18.99      | $2.50                      |
| canada   | $12.99      | $18.99     | $28.99     | $39.99      | $4.50                      |
| europe   | $14.99      | $22.99     | $34.99     | $49.99      | $6.00                      |
| pacific  | $17.99      | $27.99     | $42.99     | $59.99      | $7.00                      |

Regions map to zones: US states are `domestic`, Canadian provinces `canada`,
GB, DE and FR `europe`, AU `pacific`.

## Parcels

An order is packed into parcels of at most `shipping.maxParcelGrams` (10 kg
by default). Units are packed heaviest first, each into the first parcel that
still has room for it; a parcel may be filled to exactly the limit. A unit
heavier than the limit travels alone (and pays the per-kg surcharge).

Bundles are packed as their components.

## Express

Express multiplies every parcel's price by `shipping.expressMultiplierBp`
(15000 = 1.5x by default), rounded to the cent. Express orders never ship
free.

## Delivery estimates

Parcels leave on the next business day (the ship date itself if it is one)
and arrive after the zone's transit time in business days: domestic 3 (1
express), canada 6 (3), europe 8 (4), pacific 10 (5).
