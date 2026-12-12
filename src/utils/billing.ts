import type { Booking, Invoice, InvoiceLineItem, InvoiceStatus, Payment, Venue } from '../types';

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface InvoiceCalculationResult {
  subtotal: number;
  discount: number;
  taxableAmount: number;
  taxAmount: number;
  totalAmount: number;
}

export function calculateInvoiceTotals(
  lineItems: InvoiceLineItem[],
  taxRatePercent: number,
  discountAmount = 0
): InvoiceCalculationResult {
  const rawSubtotal = lineItems.reduce((sum, item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const price = Math.max(0, Number(item.unitPrice) || 0);
    return sum + qty * price;
  }, 0);

  const subtotal = roundCurrency(rawSubtotal);
  const clampedDiscount = roundCurrency(Math.min(subtotal, Math.max(0, Number(discountAmount) || 0)));
  const taxableAmount = roundCurrency(Math.max(0, subtotal - clampedDiscount));
  const clampedTaxRate = Math.min(100, Math.max(0, Number(taxRatePercent) || 0));
  const taxAmount = roundCurrency(taxableAmount * (clampedTaxRate / 100));
  const totalAmount = roundCurrency(taxableAmount + taxAmount);

  return {
    subtotal,
    discount: clampedDiscount,
    taxableAmount,
    taxAmount,
    totalAmount,
  };
}

export interface PaymentSummaryResult {
  amountPaid: number;
  balanceDue: number;
  status: InvoiceStatus;
}

export function calculatePaymentSummary(
  totalAmount: number,
  payments: Pick<Payment, 'amount'>[],
  currentStatus: InvoiceStatus
): PaymentSummaryResult {
  const safeTotal = roundCurrency(Math.max(0, totalAmount));
  const rawPaid = payments.reduce((sum, p) => sum + Math.max(0, Number(p.amount) || 0), 0);
  const amountPaid = roundCurrency(rawPaid);
  const balanceDue = roundCurrency(Math.max(0, safeTotal - amountPaid));

  if (currentStatus === 'void') {
    return { amountPaid, balanceDue: 0, status: 'void' };
  }

  let status: InvoiceStatus = currentStatus;
  if (safeTotal > 0 && balanceDue <= 0) {
    status = 'paid';
  } else if (amountPaid > 0 && balanceDue > 0) {
    status = 'partially_paid';
  } else if (amountPaid === 0 && (currentStatus === 'paid' || currentStatus === 'partially_paid')) {
    status = 'sent';
  }

  return { amountPaid, balanceDue, status };
}

export function timeToMinutes(timeStr: string): number {
  const parts = timeStr.split(':');
  if (parts.length !== 2) return -1;
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return -1;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return -1;
  return hours * 60 + minutes;
}

export interface ConflictCheckResult {
  conflict: boolean;
  conflictingBooking?: Booking;
  reason?: string;
}

export function hasBookingConflict(
  candidate: Pick<Booking, 'id' | 'venueId' | 'eventDate' | 'startTime' | 'endTime' | 'status'>,
  existingBookings: Booking[]
): ConflictCheckResult {
  if (candidate.status === 'cancelled') {
    return { conflict: false };
  }

  const candStart = timeToMinutes(candidate.startTime);
  const candEnd = timeToMinutes(candidate.endTime);

  if (candStart < 0 || candEnd < 0 || candEnd <= candStart) {
    return {
      conflict: true,
      reason: 'End time must be after start time.',
    };
  }

  for (const existing of existingBookings) {
    if (existing.id === candidate.id) continue;
    if (existing.status === 'cancelled') continue;
    if (existing.venueId !== candidate.venueId) continue;
    if (existing.eventDate !== candidate.eventDate) continue;

    const exStart = timeToMinutes(existing.startTime);
    const exEnd = timeToMinutes(existing.endTime);
    if (exStart < 0 || exEnd < 0) continue;

    // Two intervals [candStart, candEnd) and [exStart, exEnd) overlap iff candStart < exEnd && exStart < candEnd
    if (candStart < exEnd && exStart < candEnd) {
      return {
        conflict: true,
        conflictingBooking: existing,
        reason: `Conflicts with "${existing.eventTitle}" (${existing.startTime}–${existing.endTime}) on ${existing.eventDate}.`,
      };
    }
  }

  return { conflict: false };
}

export function formatTimeMinutes(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getBookedSlotsForVenueDate(
  venueId: string,
  eventDate: string,
  existingBookings: Booking[],
  excludeBookingId?: string
): Booking[] {
  if (!venueId || !eventDate) return [];
  return existingBookings
    .filter(
      (b) =>
        b.id !== excludeBookingId &&
        b.status !== 'cancelled' &&
        b.venueId === venueId &&
        b.eventDate === eventDate
    )
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export interface TimeSlotSuggestion {
  startTime: string;
  endTime: string;
}

export function findAvailableTimeSlots(
  venueId: string,
  eventDate: string,
  durationMinutes: number,
  existingBookings: Booking[],
  excludeBookingId?: string
): TimeSlotSuggestion[] {
  if (!venueId || !eventDate) return [];
  const safeDuration = Math.max(60, Math.min(12 * 60, Math.round(durationMinutes) || 240));
  const dayStart = 7 * 60; // 07:00
  const dayEnd = 23 * 60; // 23:00

  const booked = getBookedSlotsForVenueDate(venueId, eventDate, existingBookings, excludeBookingId)
    .map((b) => ({
      start: timeToMinutes(b.startTime),
      end: timeToMinutes(b.endTime),
    }))
    .filter((interval) => interval.start >= 0 && interval.end > interval.start)
    .sort((a, b) => a.start - b.start);

  // Merge overlapping booked intervals into free gaps
  const merged: Array<{ start: number; end: number }> = [];
  for (const interval of booked) {
    const last = merged[merged.length - 1];
    if (!last || interval.start > last.end) {
      merged.push({ ...interval });
    } else {
      last.end = Math.max(last.end, interval.end);
    }
  }

  const freeGaps: Array<{ start: number; end: number }> = [];
  let cursor = dayStart;
  for (const b of merged) {
    if (b.start > cursor) {
      freeGaps.push({ start: cursor, end: Math.min(b.start, dayEnd) });
    }
    cursor = Math.max(cursor, b.end);
  }
  if (cursor < dayEnd) {
    freeGaps.push({ start: cursor, end: dayEnd });
  }

  const suggestions: TimeSlotSuggestion[] = [];
  for (const gap of freeGaps) {
    if (gap.end - gap.start >= safeDuration) {
      const slotStart = gap.start;
      const slotEnd = slotStart + safeDuration;
      suggestions.push({
        startTime: formatTimeMinutes(slotStart),
        endTime: formatTimeMinutes(slotEnd),
      });
    }
  }
  return suggestions;
}

export function calculateBookingQuote(
  venue: Pick<Venue, 'hourlyRate' | 'dayRate'> | undefined,
  startTime: string,
  endTime: string
): number {
  if (!venue) return 0;
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  if (start < 0 || end <= start) return 0;
  const durationHours = (end - start) / 60;
  if (durationHours >= 8 && venue.dayRate > 0) {
    return roundCurrency(venue.dayRate);
  }
  return roundCurrency(durationHours * venue.hourlyRate);
}

export function generateNextInvoiceNumber(existingInvoices: Pick<Invoice, 'invoiceNumber'>[], year = 2026): string {
  const prefix = `INV-${year}-`;
  let maxSeq = 0;
  for (const inv of existingInvoices) {
    if (inv.invoiceNumber.startsWith(prefix)) {
      const numPart = parseInt(inv.invoiceNumber.slice(prefix.length), 10);
      if (Number.isFinite(numPart) && numPart > maxSeq) {
        maxSeq = numPart;
      }
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(3, '0');
  return `${prefix}${nextSeq}`;
}

export function formatCurrency(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const sign = safeAmount < 0 ? '-' : '';
  const absFormatted = new Intl.NumberFormat('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safeAmount));
  return `${sign}Ksh ${absFormatted}`;
}

export function formatDisplayDate(dateStr: string): string {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export interface KenyanPhoneNormalization {
  valid: boolean;
  msisdn: string;
  display: string;
  error?: string;
}

export function normalizeKenyanPhone(input: string): KenyanPhoneNormalization {
  const cleaned = (input ?? '').replace(/[\s\-()]/g, '').trim();
  if (!cleaned) {
    return {
      valid: false,
      msisdn: '',
      display: '',
      error: 'Enter a Kenyan M-Pesa phone number (e.g. 0712 345 678).',
    };
  }

  let digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  if (/^0[17]\d{8}$/.test(digits)) {
    digits = `254${digits.slice(1)}`;
  } else if (/^[17]\d{8}$/.test(digits)) {
    digits = `254${digits}`;
  }

  if (!/^254[17]\d{8}$/.test(digits)) {
    return {
      valid: false,
      msisdn: '',
      display: '',
      error: 'Enter a valid Safaricom/Kenyan number (07XX XXX XXX, 01XX XXX XXX, or +254 7XX XXX XXX).',
    };
  }

  const display = `+${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9, 12)}`;
  return {
    valid: true,
    msisdn: digits,
    display,
  };
}

export function generateMpesaReceiptCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'SLK';
  for (let i = 0; i < 7; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function getCurrentTimeHHMM(date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatDisplayTime(timeStr?: string): string {
  if (!timeStr) return '—';
  const parts = timeStr.split(':');
  if (parts.length < 2) return timeStr;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return timeStr;
  }
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}


