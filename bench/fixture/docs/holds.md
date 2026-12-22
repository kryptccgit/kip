# Order holds

Support needs to stop an order in its tracks while something is checked
(a suspected fraud, an address that doesn't exist, a customer who asked us
to wait), without losing its place or its stock.

## Placing and releasing

- `placeHold(order, reason, { today })` puts an order on hold. Its status
  becomes `held`, and the order keeps `hold: { reason, since, from }`:
  the reason (trimmed), the day of the hold, and the status it had.
- Only `reserved`, `paid` and `packed` orders can be held. Anything else,
  including an order that is already held, is a `StateError`.
- The reason is required: a missing or blank reason is a `ValidationError`.
- `releaseHold(order, { today })` puts the order back in the status it had
  when it was held and removes `hold`. Releasing an order that isn't held is
  a `StateError`.
- Both are ordinary transitions (`hold` and `release`): they return a new
  order and add a step to `history` (`{ event, from, to, on }`, plus
  `reason` for a hold).
- A held order can be cancelled; cancelling removes `hold`. A held order can
  not be packed, shipped or paid until it is released.
- Stock reserved for the order stays reserved while it is held.

## Expiry

A hold that nobody looks at must not keep stock forever.

- `expireHolds(orders, { today, config, inventory })` cancels every order
  whose hold has lasted more than `config.holdExpiryDays` business days and
  returns the whole list (unchanged orders as they were, in the same order).
- Business days are counted after the day of the hold, up to and including
  `today`, skipping weekends and `config.holidays`. With the default of 5,
  an order held on a Monday with no holidays that week is still held on the
  next Monday (5 business days) and expires on the Tuesday (6).
- The cancel step has the reason `hold expired`.
- When `inventory` is given, the stock reserved for an expired order is
  released.
- `holdExpiryDays` is a config setting: a whole number, at least 1, default 5.

## Searching

`status = held` finds held orders, and the `hold` field is the hold reason
(empty for orders that aren't held), so `hold ~ fraud` works.

## Command line

`parcel holds --orders <file> [--today YYYY-MM-DD] [--expire]` prints one
line per held order, oldest hold first (then by id), with tab-separated
fields: id, the day of the hold, business days held so far, reason.

With `--expire`, holds that have run out are expired first: each prints
`expired<TAB><id>` before the list, and they are not listed as held.
