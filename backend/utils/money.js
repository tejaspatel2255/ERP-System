/**
 * Integer-paise money utilities to avoid IEEE-754 floating point errors.
 */

export const toPaise = (value, { allowNegative = false, allowZero = true } = {}) => {
  if (value === null || value === undefined || value === '') {
    const err = new Error('Monetary value is required.');
    err.statusCode = 400;
    throw err;
  }

  const str = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    const err = new Error(`Invalid monetary value: ${value}`);
    err.statusCode = 400;
    throw err;
  }

  const parts = str.split('.');
  if (parts[1] && parts[1].length > 2) {
    const err = new Error(`Monetary value cannot have more than 2 decimal places: ${value}`);
    err.statusCode = 400;
    throw err;
  }

  const num = Number(str);
  if (!Number.isFinite(num)) {
    const err = new Error(`Invalid monetary value: ${value}`);
    err.statusCode = 400;
    throw err;
  }

  const paise = Math.round(num * 100);
  if (!allowNegative && paise < 0) {
    const err = new Error('Monetary value cannot be negative.');
    err.statusCode = 400;
    throw err;
  }
  if (!allowZero && paise === 0) {
    const err = new Error('Monetary value must be greater than zero.');
    err.statusCode = 400;
    throw err;
  }
  return paise;
};

export const fromPaise = (paise) => {
  return (Math.round(paise) / 100).toFixed(2);
};

export const roundHalfUp2 = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
};

/**
 * Compute line math in integer paise.
 * @param {{ qty: number|string, unit_price: number|string, discount?: number|string, tax_pct?: number|string }} line
 */
export const computeLineTotals = (line) => {
  const qty = Number(line.qty);
  if (!Number.isFinite(qty) || qty <= 0) {
    const err = new Error('Line quantity must be greater than zero.');
    err.statusCode = 400;
    throw err;
  }

  const unitPricePaise = toPaise(line.unit_price, { allowNegative: false, allowZero: true });
  const subtotalPaise = Math.round(qty * unitPricePaise);

  const discountPaise = line.discount !== undefined && line.discount !== null && line.discount !== ''
    ? toPaise(line.discount, { allowNegative: false, allowZero: true })
    : 0;
  if (discountPaise > subtotalPaise) {
    const err = new Error('Line discount cannot exceed line subtotal.');
    err.statusCode = 400;
    throw err;
  }

  const taxPct = line.tax_pct !== undefined && line.tax_pct !== null && line.tax_pct !== ''
    ? Number(line.tax_pct)
    : 0;
  if (!Number.isFinite(taxPct) || taxPct < 0 || taxPct > 100) {
    const err = new Error('tax_pct must be between 0 and 100.');
    err.statusCode = 400;
    throw err;
  }

  const taxablePaise = subtotalPaise - discountPaise;
  const taxPaise = Math.round((taxablePaise * taxPct) / 100);
  const lineTotalPaise = taxablePaise + taxPaise;

  return {
    qty,
    unitPricePaise,
    subtotalPaise,
    discountPaise,
    taxablePaise,
    taxPct,
    taxPaise,
    lineTotalPaise
  };
};

export default { toPaise, fromPaise, roundHalfUp2, computeLineTotals };
