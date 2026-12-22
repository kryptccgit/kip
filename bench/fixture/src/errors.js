export class ParcelError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = this.constructor.name;
    Object.assign(this, details);
  }
}

export class ValidationError extends ParcelError {}

export class ConfigError extends ParcelError {
  constructor(problems) {
    super(`invalid config: ${problems.join('; ')}`, { problems });
  }
}

export class StateError extends ParcelError {}

export class InventoryError extends ParcelError {}

export class QueryError extends ParcelError {}

export class NotFoundError extends ParcelError {}
