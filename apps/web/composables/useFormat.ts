import { formatTHB, toMinor } from '@serein/shared';

const TZ = 'Asia/Bangkok';

const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
const dateShortFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' });
const weekdayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const STATUS_LABELS: Record<string, string> = {
  PENDING_PAYMENT: 'Pending payment',
  PENDING_CONFIRMATION: 'Pending confirmation',
  PENDING: 'Pending',
  SUBMITTED: 'Awaiting review',
  APPROVED: 'Approved',
  PAID: 'Paid',
  PROCESSING: 'Processing',
  READY_FOR_PICKUP: 'Ready for pickup',
  SHIPPED: 'Shipped',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
  PARTIALLY_REFUNDED: 'Partially refunded',
  REJECTED: 'Rejected',
  CONFIRMED: 'Confirmed',
  CHECKED_IN: 'Checked in',
  IN_SERVICE: 'In service',
  NO_SHOW: 'No-show',
  EXPIRED: 'Expired',
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  USED: 'Used',
  RELEASED: 'Released',
  CONSUMED: 'Consumed',
  PENDING_REVIEW: 'Pending review',
  LEAVE: 'Leave',
  BLOCKED: 'Blocked',
  TRAINING: 'Training',
  DELIVERY: 'Delivery',
  PICKUP: 'Store pickup',
  EARN: 'Earned',
  REDEEM: 'Redeemed',
  ADJUST: 'Adjustment',
  EXPIRE: 'Expired points',
  REVERSAL: 'Reversal',
  PURCHASE_IN: 'Purchase in',
  SALE_OUT: 'Sale out',
  RETURN_IN: 'Return in',
  ADJUSTMENT: 'Adjustment',
  RESERVED: 'Reserved',
  NEW: 'New',
  READ: 'Read',
  ARCHIVED: 'Archived',
  PROMPTPAY_QR: 'PromptPay QR',
  BANK_TRANSFER: 'Bank transfer',
  SANDBOX_CARD: 'Sandbox card',
  DEPOSIT: 'Deposit',
  BALANCE: 'Balance',
  ORDER: 'Order',
  MEMBER: 'Member',
  SILVER: 'Silver',
  GOLD: 'Gold',
};

const TONES: Record<string, string> = {
  PENDING_PAYMENT: 'warning',
  PENDING_CONFIRMATION: 'warning',
  PENDING: 'warning',
  SUBMITTED: 'info',
  APPROVED: 'success',
  PAID: 'success',
  PROCESSING: 'info',
  READY_FOR_PICKUP: 'info',
  SHIPPED: 'info',
  COMPLETED: 'success',
  CANCELLED: 'danger',
  REJECTED: 'danger',
  REFUNDED: 'neutral',
  PARTIALLY_REFUNDED: 'neutral',
  CONFIRMED: 'success',
  CHECKED_IN: 'info',
  IN_SERVICE: 'info',
  NO_SHOW: 'danger',
  EXPIRED: 'neutral',
  ACTIVE: 'success',
  INACTIVE: 'neutral',
  USED: 'neutral',
  PENDING_REVIEW: 'warning',
  NEW: 'info',
  READ: 'neutral',
  ARCHIVED: 'neutral',
  GOLD: 'bronze',
  SILVER: 'info',
  MEMBER: 'neutral',
};

export function useFormat() {
  const money = (value: number | string | null | undefined, options: { decimals?: boolean } = {}): string => {
    if (value === null || value === undefined) return '—';
    try {
      const minor = typeof value === 'number' ? value : toMinor(value);
      return formatTHB(minor, options);
    } catch {
      return '—';
    }
  };
  const minorToTHB = (minor: number, options: { decimals?: boolean } = {}): string => formatTHB(minor, options);
  const toDate = (value: string | Date | null | undefined): Date | null => {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  return {
    money,
    minorToTHB,
    formatDate: (value: string | Date | null | undefined) => {
      const d = toDate(value);
      return d ? dateFmt.format(d) : '—';
    },
    formatDateShort: (value: string | Date | null | undefined) => {
      const d = toDate(value);
      return d ? dateShortFmt.format(d) : '—';
    },
    formatWeekday: (value: string | Date | null | undefined) => {
      const d = toDate(value);
      return d ? weekdayFmt.format(d) : '—';
    },
    formatTime: (value: string | Date | null | undefined) => {
      const d = toDate(value);
      return d ? timeFmt.format(d) : '—';
    },
    formatDateTime: (value: string | Date | null | undefined) => {
      const d = toDate(value);
      return d ? dateTimeFmt.format(d) : '—';
    },
    formatDateTimeInput: (value: string | Date | null | undefined) => {
      const d = toDate(value);
      if (!d) return '';
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TZ,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(d);
      const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
      return `${get('year')}-${get('month')}-${get('day')}T${get('hour') === '24' ? '00' : get('hour')}:${get('minute')}`;
    },
    statusLabel: (status: string | null | undefined) => {
      if (!status) return '—';
      return STATUS_LABELS[status] ?? status.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
    },
    statusTone: (status: string | null | undefined) => (status ? (TONES[status] ?? 'neutral') : 'neutral'),
    initials: (name: string | null | undefined) =>
      (name ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('') || 'S',
    roleLabel: (role: string | null | undefined) =>
      (role ?? '').replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()),
  };
}

export function bangkokDateString(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function addDaysToDateString(dateString: string, days: number): string {
  const [year = 1970, month = 1, day = 1] = dateString.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
}

export function dayOfWeekForDateString(dateString: string): number {
  const [year = 1970, month = 1, day = 1] = dateString.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function localDateTimeToIso(value: string): string {
  // datetime-local values from the admin are interpreted as Asia/Bangkok (UTC+07:00, no DST).
  if (!value) return '';
  const withSeconds = value.length === 16 ? `${value}:00` : value;
  return new Date(`${withSeconds}+07:00`).toISOString();
}
