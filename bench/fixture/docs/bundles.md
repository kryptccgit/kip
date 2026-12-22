# Bundles

A bundle is a catalog product sold as one item but made of other products,
like a tea starter kit (a mug and two packs of tea).

```json
{
  "sku": "KIT-TEA",
  "name": "Tea starter kit",
  "priceCents": 2999,
  "category": "bundle",
  "components": [
    { "sku": "MUG-01", "qty": 1 },
    { "sku": "TEA-01", "qty": 2 }
  ]
}
```

## Catalog

- A product with `components` is a bundle. It needs no `weightGrams`: its
  weight is the sum of its components' weights times their quantities.
- Every component must be a product in the same catalog, must not be a
  bundle itself, and needs a positive whole `qty`. A bundle with no
  components is invalid. A bad bundle makes the `Catalog` constructor throw
  a `ValidationError`, like any other bad product.
- `catalog.expand(sku, qty)` gives the units behind `qty` of a sku: the
  components (each `qty` multiplied) for a bundle, the product itself
  otherwise. Each unit is `{ sku, qty, product }`.
- `catalog.weightOf(sku)` is the weight of one of that sku.

## Pricing

- A bundle is one line on the order at the bundle's price.
- Discounts treat the line like any other. Its category is `bundle`, so a
  coupon limited to a category never applies to it.
- Tax: the line's amount after discounts is split over the components in
  proportion to their list price times quantity (to the cent, the parts add
  up exactly), and each part is taxed as its component would be: exempt
  categories and untaxable products pay nothing. The line's tax is the sum.
- Shipping: the bundle is packed as its components, unit by unit.

## Stock

Reserving an order reserves the components of its bundles, added to the
same skus ordered on their own: an order of one KIT-TEA and one MUG-01
needs two MUG-01 and two TEA-01. `stockNeeded(order, catalog)` lists them.

## Returns

A returned bundle refunds its share of the line, with the tax split over
the components as above.
