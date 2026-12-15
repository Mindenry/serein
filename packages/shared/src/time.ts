export const BUSINESS_TIMEZONE = 'Asia/Bangkok';

/** Parses "HH:mm" or "HH:mm:ss" into minutes from midnight. */
export function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error(`Invalid time: ${value}`);
  }
  return hours * 60 + minutes;
}

export function minutesToTime(minutes: number): string {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes >= 24 * 60) throw new Error('Invalid minutes');
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export const WEEKDAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const DEFAULT_SLOT_STEP_MINUTES = 30;
export const HOLD_TTL_MINUTES = 10;
export const APPOINTMENT_PAYMENT_WINDOW_MINUTES = 30;

export const MEMBERSHIP_TIER_THRESHOLDS = {
  SILVER: 500,
  GOLD: 1500,
} as const;
