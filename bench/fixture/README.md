# parcel

A small order-fulfilment library and command line tool: prices orders
(discounts, coupons, tax, shipping), reserves stock, moves orders through
their states, searches them, and writes monthly reports and CSV exports.

No dependencies. Node 20 or later.

```
npm test
node bin/parcel.js --help
```

## Money and dates

All amounts are integer cents. Rates are basis points (725 = 7.25%).
Rounding is to the nearest cent, halves away from zero, so -72.5 cents
rounds to -73. `toCents` accepts `"12.5"`, `"$1,234.50"` and numbers of
dollars.

Dates are `YYYY-MM-DD` strings with no time zone. Business days skip
weekends and the holidays listed in the config.

## Pricing

`priceOrder(order, { catalog, coupons, config, today })` returns the lines,
the coupons that were accepted and rejected, the parcels, and the totals.

1. Each line is `qty x price`.
2. Coupons are checked (`today` defaults to the day the order was placed):
   unknown, expired (the `expires` date is the last valid day), below the
   coupon's minimum subtotal, duplicates. A coupon with `stackable: false`
   can't be combined: when one is among the valid coupons, only the first
   valid coupon is kept.
3. Discounts: free units ("3 for 2") first, then percentages in the order the
   coupons were given, each on what is left to pay after the ones before,
   then fixed amounts. A discount is spread over the lines it applies to in
   proportion to what is left on each line.
4. Shipping: the units are packed into parcels (see docs/rates.md) and each
   parcel pays its zone's rate. Express multiplies each parcel's rate by
   `shipping.expressMultiplierBp`. Orders in a free-shipping zone whose
   subtotal after discounts reaches `shipping.freeOverCents` ship free,
   unless they go express.
5. Tax: each line is taxed on its amount after discounts, rounded per line,
   unless the product isn't taxable or its category is exempt in the region.
   Some regions tax shipping too.

Bundles (catalog products with `components`) are described in
docs/bundles.md.

## Returns

`priceReturn(order, items, ctx)` gives the refund for returned units: each
unit's share of its line after discounts, and the tax on it, as negative
amounts. Shipping is not refunded. An order can be returned within
`returnDays` days of delivery (the delivery day plus 30 days by default).

## Order states

```
pending -> reserved -> paid -> packed -> shipped -> delivered -> returned
cancel: from pending, reserved, paid, held
```

`transition(order, event, { today })` returns a new order and records the
step in `history`. Holds are described in docs/holds.md.

## Inventory

`Inventory#reserve(orderId, items)` holds stock for an order, all or
nothing. `commit` removes it from stock when the order ships, `release`
gives it back. `reserveBatch` reserves a list of pending orders in order.

## Searching

`OrderStore#search(query)` takes a small query language, described in
docs/query.md:

```
status = shipped and total > 100
region in (GB, DE, FR) and not coupon = VIP25
customer ~ "acme" or placed >= 2026-03-01
```

## Event queue

`EventQueue` hands events to a handler. Events with the same key are handled
one at a time, in the order they were pushed, retries included; a failing
handler is retried after a doubling backoff and after `maxAttempts` the event
goes to the dead letters. Time comes from a scheduler: `ManualScheduler`
lets tests move the clock by hand.

## Reports

`monthlyReport(orders, ctx, { since, until })`: an order counts once it has
been paid, unless it was cancelled later, in the month it was placed. A
return counts in the month it came back. Each month has totals, shipping by
zone and the discount each coupon gave (`byCoupon`). `--since` and `--until`
limit the report to orders placed (and returns made) in that range, both
days included.

## Config

`resolveConfig(overrides)` fills in defaults (see `DEFAULTS` in
src/config.js), merging nested sections, and rejects unknown keys and bad
values. `loadConfigFile(path)` does the same for a JSON file.

## Command line

```
node bin/parcel.js quote examples/order.json
node bin/parcel.js report --orders examples/orders.json
node bin/parcel.js report --orders examples/orders.json --format json
node bin/parcel.js search "status = shipped and total > 100" --orders examples/orders.json
node bin/parcel.js import examples/orders.csv --out /tmp/orders.json
node bin/parcel.js export --orders examples/orders.json
node bin/parcel.js reserve --orders examples/batch.json --stock examples/stock.json
node bin/parcel.js holds --orders examples/orders.json --today 2026-04-01
```

`report` and `search` print a table, or JSON with `--format json`.
`--config` points at a config file such as examples/parcel.config.json.
