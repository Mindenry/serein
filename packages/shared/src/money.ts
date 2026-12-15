/**
 * Money is stored as DECIMAL(12,2) in PostgreSQL and manipulated as integer satang
 * (minor units) everywhere in TypeScript. No floating point arithmetic is used
 * for prices, discounts or totals.
 */
export type MoneyInput = string | number;

const MONEY_PATTERN = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

export function toMinor(value: MoneyInput): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Invalid money value: ${value}`);
    if (!Number.isInteger(value * 100)) {
      throw new Error(`Money value has more than 2 decimal places: ${value}`);
    }
    return Math.round(value * 100);
  }
  const trimmed = value.trim();
  const match = MONEY_PATTERN.exec(trimmed);
  if (!match) throw new Error(`Invalid money value: "${value}"`);
  const sign = match[1] ? -1 : 1;
  const whole = Number(match[2]);
  const fraction = (match[3] ?? '').padEnd(2, '0');
  return sign * (whole * 100 + Number(fraction));
}

export function fromMinor(minor: number): string {
  if (!Number.isSafeInteger(minor)) throw new Error(`Invalid minor amount: ${minor}`);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function addMinor(...amounts: number[]): number {
  return amounts.reduce((sum, amount) => sum + amount, 0);
}

export function multiplyMinor(minor: number, quantity: number): number {
  if (!Number.isInteger(quantity) || quantity < 0) throw new Error('Quantity must be a non-negative integer');
  return minor * quantity;
}

/** basisPoints: 1000 = 10.00% */
export function percentageOf(minor: number, basisPoints: number): number {
  if (!Number.isInteger(basisPoints) || basisPoints < 0) throw new Error('Invalid percentage');
  return Math.round((minor * basisPoints) / 10000);
}

/** Converts a percentage stored as DECIMAL(5,2) (e.g. "10.00") into basis points (1000). */
export function percentToBasisPoints(value: MoneyInput): number {
  return toMinor(value);
}

export function formatTHB(minor: number, options: { decimals?: boolean } = {}): string {
  const decimals = options.decimals ?? true;
  const value = minor / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'THB',
    minimumFractionDigits: decimals ? 2 : 0,
    maximumFractionDigits: decimals ? 2 : 0,
  })
    .format(value)
    .replace('THB', '฿')
    .replace(/฿\s+/, '฿')
    .trim();
}

export function formatMinorPlain(minor: number): string {
  return (minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
