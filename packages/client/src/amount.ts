/** Stellar keeps 7 decimal places. Amounts are always whole units of 0.0000001. */
const PLACES = 7;
const ONE = 10n ** BigInt(PLACES);

export function parseAmount(text: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(text.trim().replaceAll(',', ''));
  if (!match) throw new Error('Enter an amount such as 50 or 49.99');
  return BigInt(match[1]!) * ONE + BigInt((match[2] ?? '').padEnd(PLACES, '0'));
}

/** Shows cents, or every decimal when rounding would hide something. */
export function formatAmount(units: bigint): string {
  const sign = units < 0n ? '-' : '';
  const size = units < 0n ? -units : units;
  const whole = (size / ONE).toLocaleString('en-US');
  const decimals = (size % ONE).toString().padStart(PLACES, '0');
  if (size % ONE === 0n) return `${sign}${whole}`;
  return `${sign}${whole}.${decimals.slice(0, 2)}${decimals.slice(2).replace(/0+$/, '')}`;
}

/** What share of `whole` is `part`, from 0 to 1. */
export function share(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  return Number((part * 1_000_000_000n) / whole) / 1_000_000_000;
}
