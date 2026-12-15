import { describe, expect, it } from 'vitest';
import { addDaysToDateString, bangkokDateString, dayOfWeekForDateString, localDateTimeToIso, useFormat } from '../composables/useFormat';

describe('web formatting helpers (Asia/Bangkok)', () => {
  it('adds days across month and year boundaries', () => {
    expect(addDaysToDateString('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDateString('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysToDateString('2026-12-15', 7)).toBe('2026-12-22');
  });

  it('computes weekdays for calendar dates', () => {
    expect(dayOfWeekForDateString('2026-12-15')).toBe(2); // Tuesday
    expect(dayOfWeekForDateString('2026-12-20')).toBe(0); // Sunday
  });

  it('interprets admin datetime-local values as Bangkok time (UTC+07:00)', () => {
    expect(localDateTimeToIso('2026-12-15T10:00')).toBe('2026-12-15T03:00:00.000Z');
    expect(localDateTimeToIso('2026-12-15T23:30:00')).toBe('2026-12-15T16:30:00.000Z');
  });

  it('formats dates and times in Bangkok regardless of host timezone', () => {
    const fmt = useFormat();
    expect(fmt.formatDate('2026-12-15T18:30:00.000Z')).toBe('16 Dec 2026');
    expect(fmt.formatTime('2026-12-15T18:30:00.000Z')).toBe('01:30');
    expect(bangkokDateString(new Date('2026-12-15T18:30:00.000Z'))).toBe('2026-12-16');
  });

  it('formats money, status labels and tones consistently', () => {
    const fmt = useFormat();
    expect(fmt.minorToTHB(280000)).toContain('2,800.00');
    expect(fmt.minorToTHB(280000)).toMatch(/^฿/);
    expect(fmt.money('800.00')).toContain('800.00');
    expect(fmt.statusLabel('PENDING_PAYMENT')).toBe('Pending payment');
    expect(fmt.statusTone('APPROVED')).toBe('success');
    expect(fmt.statusTone('REJECTED')).toBe('danger');
    expect(fmt.initials('Narin Thongchai')).toBe('NT');
  });
});
