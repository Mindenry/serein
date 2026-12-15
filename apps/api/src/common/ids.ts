import { DateTime } from 'luxon';
import { randomBytes, randomInt } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomCode(length: number): string {
  let result = '';
  for (let i = 0; i < length; i += 1) result += ALPHABET[randomInt(0, ALPHABET.length)];
  return result;
}

export function dateStamp(timezone = 'Asia/Bangkok'): string {
  return DateTime.now().setZone(timezone).toFormat('yyMMdd');
}

export function makeBusinessNumber(prefix: string, timezone = 'Asia/Bangkok'): string {
  return `${prefix}-${dateStamp(timezone)}-${randomCode(6)}`;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}
