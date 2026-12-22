# Order search language

```
status = shipped and total > 100
region in (GB, DE, FR) and not coupon = VIP25
(customer ~ "acme" or customer ~ globex) and items >= 3
placed >= 2026-03-01 and placed < 2026-04-01
placed >= -30d
```

A query is comparisons joined with `and`, `or` and `not`, with parentheses
for grouping. `not` binds tightest, then `and`, then `or`, so
`a or b and c` means `a or (b and c)`. Keywords are case-insensitive.

## Fields

| field      | kind   | what it is                                     |
|------------|--------|------------------------------------------------|
| `id`       | text   | order id                                       |
| `customer` | text   | customer name                                  |
| `region`   | text   | region code, e.g. `US-CA`                      |
| `zone`     | text   | shipping zone                                  |
| `status`   | text   | order status                                   |
| `hold`     | text   | the hold reason, empty when not held           |
| `sku`      | list   | skus on the order (matches if any does)        |
| `coupon`   | list   | coupon codes on the order                      |
| `items`    | number | number of units                                |
| `total`    | money  | order total, written in dollars: `total > 99.5` |
| `placed`   | date   | the day the order was placed                   |

## Operators

- Text and list fields: `=`, `!=` (case-insensitive) and `~` (contains,
  case-insensitive). For a list field `!=` means none of them is equal.
- Numbers and money: `=`, `!=`, `>`, `>=`, `<`, `<=`.
- Dates: the same as numbers. A date is `YYYY-MM-DD`, or relative to today:
  `-30d` is 30 days ago, `-10bd` is 10 business days ago (weekends and the
  config's holidays skipped).
- `field in (a, b, c)` is true when the field equals any of the values; it
  works for every field that `=` works for.

Values are bare words (`US-CA`, `shipped`), numbers, dates, or quoted strings
(`"Acme, Inc."`, single or double quotes, backslash escapes the next
character).

A query that names an unknown field, uses an operator a field doesn't
support, or has a value of the wrong kind is rejected with a `QueryError`
before any order is looked at.

On the command line, `parcel search` takes `--today YYYY-MM-DD` for relative
dates (it defaults to the real date) and uses the holidays from `--config`.
