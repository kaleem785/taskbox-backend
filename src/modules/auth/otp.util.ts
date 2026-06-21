import { randomInt, timingSafeEqual } from 'crypto';

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 15 * 60 * 1000;

/** Cryptographically-random numeric OTP of the given length. */
export function generateNumericOtp(length: number = OTP_LENGTH): string {
  let out = '';
  for (let i = 0; i < length; i++) out += randomInt(0, 10).toString();
  return out;
}

/** Constant-time comparison of two booleans to defeat timing oracles. */
export function constantTimeBoolEq(a: boolean, b: boolean): boolean {
  const ba = Buffer.from([a ? 1 : 0]);
  const bb = Buffer.from([b ? 1 : 0]);
  return timingSafeEqual(ba, bb);
}

/** Minimal HTML escaping for values interpolated into transactional emails. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

/** Parse a duration like `15m`, `7d`, `30s` into milliseconds. Bare numbers = seconds. */
export function parseDurationToMs(input: string): number {
  const m = /^(\d+)\s*([smhd])?$/.exec(input.trim());
  if (!m) return Number(input);
  const value = Number(m[1]);
  switch (m[2]) {
    case 's':
      return value * 1000;
    case 'm':
      return value * 60 * 1000;
    case 'h':
      return value * 60 * 60 * 1000;
    case 'd':
      return value * 24 * 60 * 60 * 1000;
    default:
      return value * 1000;
  }
}
