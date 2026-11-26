// Amounts are stored as signed integer cents. Parsing is done on the string
// (never via floats) so "0.29" is exactly 29 cents.

export type Parsed =
  | { kind: 'empty' }
  | { kind: 'ok'; cents: number }
  | { kind: 'invalid' };

/** Accepts: 1234.56  1,234.56  $1,234.56  -50  -$50  $-50  (50)  +12 */
export function parseAmount(raw: string): Parsed {
  let s = raw.trim();
  if (!s) return { kind: 'empty' };

  let neg = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    neg = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/[$,\s]/g, '');
  if (s.startsWith('-')) {
    neg = !neg;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  const m = /^(\d*)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m || (m[1] === '' && !m[2])) return { kind: 'invalid' };

  const whole = m[1] ? Number(m[1]) : 0;
  const frac = Number((m[2] ?? '').padEnd(2, '0'));
  const cents = whole * 100 + frac;
  if (!Number.isSafeInteger(cents)) return { kind: 'invalid' };
  return { kind: 'ok', cents: neg && cents !== 0 ? -cents : cents };
}

const nf = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Display format, e.g. -1,234.56 */
export function formatCents(cents: number): string {
  return nf.format(cents / 100);
}

/** Plain editable format, e.g. -1234.56 */
export function centsToInput(cents: number): string {
  const abs = Math.abs(cents);
  const s = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  return cents < 0 ? `-${s}` : s;
}

export function signedDelta(cents: number): string {
  if (cents === 0) return '0.00';
  return (cents > 0 ? '+' : '') + formatCents(cents);
}
