import { NotFoundError, ValidationError } from './errors.js';

const SKU_RE = /^[A-Z0-9][A-Z0-9-]*$/;

function checkProduct(product) {
  const problems = [];
  if (!SKU_RE.test(product.sku ?? '')) problems.push(`bad sku ${JSON.stringify(product.sku)}`);
  if (!product.name) problems.push(`${product.sku}: name is required`);
  if (!Number.isInteger(product.priceCents) || product.priceCents < 0) {
    problems.push(`${product.sku}: priceCents must be a whole number of cents`);
  }
  if (!product.components && (!Number.isInteger(product.weightGrams) || product.weightGrams <= 0)) {
    problems.push(`${product.sku}: weightGrams must be a positive whole number`);
  }
  if (!product.category) problems.push(`${product.sku}: category is required`);
  return problems;
}

export class Catalog {
  #products = new Map();

  constructor(products = []) {
    const problems = [];
    for (const raw of products) {
      const product = { taxable: true, ...raw, sku: String(raw.sku ?? '').toUpperCase() };
      problems.push(...checkProduct(product));
      if (this.#products.has(product.sku)) problems.push(`duplicate sku ${product.sku}`);
      this.#products.set(product.sku, Object.freeze(product));
    }
    problems.push(...this.#checkBundles());
    if (problems.length > 0) throw new ValidationError(`bad catalog: ${problems.join('; ')}`, { problems });
  }

  #checkBundles() {
    const problems = [];
    for (const product of this.#products.values()) {
      if (!product.components) continue;
      if (!Array.isArray(product.components) || product.components.length === 0) {
        problems.push(`${product.sku}: a bundle needs at least one component`);
        continue;
      }
      for (const part of product.components) {
        const inner = this.#products.get(String(part.sku).toUpperCase());
        if (!inner) problems.push(`${product.sku}: unknown component ${part.sku}`);
        else if (inner.components) problems.push(`${product.sku}: component ${part.sku} is itself a bundle`);
        if (!Number.isInteger(part.qty) || part.qty < 1) problems.push(`${product.sku}: component ${part.sku} needs a positive qty`);
      }
    }
    return problems;
  }

  get size() {
    return this.#products.size;
  }

  async has(sku) {
    return this.#products.has(String(sku).toUpperCase());
  }

  async get(sku) {
    const product = this.#products.get(String(sku).toUpperCase());
    if (!product) throw new NotFoundError(`unknown sku ${sku}`, { sku });
    return product;
  }

  async list() {
    return [...this.#products.values()];
  }

  // The physical units behind `qty` of a sku: a bundle becomes its
  // components, anything else is itself.
  async expand(sku, qty = 1) {
    const product = await this.get(sku);
    if (!product.components) return [{ sku: product.sku, qty, product }];
    const units = [];
    for (const part of product.components) {
      const inner = await this.get(part.sku);
      units.push({ sku: inner.sku, qty: part.qty * qty, product: inner });
    }
    return units;
  }

  async weightOf(sku) {
    let grams = 0;
    for (const unit of await this.expand(sku, 1)) grams += unit.product.weightGrams * unit.qty;
    return grams;
  }
}
