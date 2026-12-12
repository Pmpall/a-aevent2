import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInvoiceTotals,
  calculatePaymentSummary,
  hasBookingConflict,
  calculateBookingQuote,
  generateNextInvoiceNumber,
  formatCurrency,
  findAvailableTimeSlots,
  normalizeKenyanPhone,
  generateMpesaReceiptCode,
  getCurrentTimeHHMM,
  formatDisplayTime,
} from './billing';
import type { Booking } from '../types';

test('calculateInvoiceTotals computes subtotal, discount, tax, and total accurately', () => {
  const result = calculateInvoiceTotals(
    [
      { id: '1', description: 'Grand Conservatory Full Day', quantity: 1, unitPrice: 165000 },
      { id: '2', description: 'AV & Lighting Rig', quantity: 2, unitPrice: 15000.5 },
    ],
    16,
    5000
  );

  assert.equal(result.subtotal, 195001);
  assert.equal(result.discount, 5000);
  assert.equal(result.taxableAmount, 190001);
  assert.equal(result.taxAmount, 30400.16);
  assert.equal(result.totalAmount, 220401.16);
});

test('calculateInvoiceTotals clamps discount so total never goes negative', () => {
  const result = calculateInvoiceTotals(
    [{ id: '1', description: 'Consultation', quantity: 1, unitPrice: 5000 }],
    16,
    12000
  );
  assert.equal(result.subtotal, 5000);
  assert.equal(result.discount, 5000);
  assert.equal(result.taxableAmount, 0);
  assert.equal(result.taxAmount, 0);
  assert.equal(result.totalAmount, 0);
});

test('calculatePaymentSummary transitions invoice from sent to partially_paid to paid', () => {
  const partial = calculatePaymentSummary(150000, [{ amount: 50000 }], 'sent');
  assert.equal(partial.amountPaid, 50000);
  assert.equal(partial.balanceDue, 100000);
  assert.equal(partial.status, 'partially_paid');

  const full = calculatePaymentSummary(150000, [{ amount: 50000 }, { amount: 100000 }], 'partially_paid');
  assert.equal(full.amountPaid, 150000);
  assert.equal(full.balanceDue, 0);
  assert.equal(full.status, 'paid');

  const voided = calculatePaymentSummary(150000, [{ amount: 25000 }], 'void');
  assert.equal(voided.status, 'void');
  assert.equal(voided.balanceDue, 0);
});

test('hasBookingConflict detects overlaps and allows adjacent slots and cancelled bookings', () => {
  const existing: Booking[] = [
    {
      id: 'bk_1',
      ownerId: 'u1',
      venueId: 'ven_1',
      clientId: 'cli_1',
      eventTitle: 'Savannah Summit',
      eventType: 'Conference',
      eventDate: '2026-12-18',
      startTime: '10:00',
      endTime: '15:00',
      guestCount: 120,
      status: 'confirmed',
      quotedTotal: 110000,
      notes: '',
    },
    {
      id: 'bk_2',
      ownerId: 'u1',
      venueId: 'ven_1',
      clientId: 'cli_2',
      eventTitle: 'Cancelled Showcase',
      eventType: 'Showcase',
      eventDate: '2026-12-18',
      startTime: '16:00',
      endTime: '20:00',
      guestCount: 60,
      status: 'cancelled',
      quotedTotal: 60000,
      notes: '',
    },
  ];

  // Overlapping window on same venue & date
  const overlap = hasBookingConflict(
    {
      id: 'bk_new',
      venueId: 'ven_1',
      eventDate: '2026-12-18',
      startTime: '13:00',
      endTime: '17:00',
      status: 'pending',
    },
    existing
  );
  assert.equal(overlap.conflict, true);
  assert.equal(overlap.conflictingBooking?.id, 'bk_1');

  // Adjacent end-to-start (15:00 to 18:00) + overlaps only with cancelled bk_2 -> allowed!
  const adjacent = hasBookingConflict(
    {
      id: 'bk_new',
      venueId: 'ven_1',
      eventDate: '2026-12-18',
      startTime: '15:00',
      endTime: '18:00',
      status: 'confirmed',
    },
    existing
  );
  assert.equal(adjacent.conflict, false);

  // Editing bk_1 itself should not conflict with itself
  const selfEdit = hasBookingConflict(
    {
      id: 'bk_1',
      venueId: 'ven_1',
      eventDate: '2026-12-18',
      startTime: '10:00',
      endTime: '15:30',
      status: 'confirmed',
    },
    existing
  );
  assert.equal(selfEdit.conflict, false);

  // Invalid time window
  const invalidTime = hasBookingConflict(
    {
      id: 'bk_new',
      venueId: 'ven_1',
      eventDate: '2026-12-19',
      startTime: '18:00',
      endTime: '16:00',
      status: 'pending',
    },
    existing
  );
  assert.equal(invalidTime.conflict, true);
});

test('findAvailableTimeSlots suggests non-overlapping windows around booked slots', () => {
  const existing: Booking[] = [
    {
      id: 'bk_1',
      ownerId: 'u1',
      venueId: 'ven_1',
      clientId: 'cli_1',
      eventTitle: 'Morning Briefing',
      eventType: 'Conference',
      eventDate: '2026-12-18',
      startTime: '08:00',
      endTime: '12:00',
      guestCount: 80,
      status: 'confirmed',
      quotedTotal: 60000,
      notes: '',
    },
    {
      id: 'bk_2',
      ownerId: 'u1',
      venueId: 'ven_1',
      clientId: 'cli_2',
      eventTitle: 'Evening Gala',
      eventType: 'Corporate Gala',
      eventDate: '2026-12-18',
      startTime: '17:00',
      endTime: '23:00',
      guestCount: 150,
      status: 'confirmed',
      quotedTotal: 132000,
      notes: '',
    },
  ];

  const slots = findAvailableTimeSlots('ven_1', '2026-12-18', 240, existing);
  assert.deepEqual(slots, [{ startTime: '12:00', endTime: '16:00' }]);
});

test('calculateBookingQuote switches between hourlyRate and dayRate at 8+ hours', () => {
  const venue = { hourlyRate: 15000, dayRate: 110000 };
  assert.equal(calculateBookingQuote(venue, '09:00', '13:00'), 60000);
  assert.equal(calculateBookingQuote(venue, '09:00', '18:00'), 110000);
});

test('generateNextInvoiceNumber increments sequentially', () => {
  assert.equal(generateNextInvoiceNumber([]), 'INV-2026-001');
  assert.equal(
    generateNextInvoiceNumber([{ invoiceNumber: 'INV-2026-004' }, { invoiceNumber: 'INV-2026-002' }]),
    'INV-2026-005'
  );
});

test('formatCurrency formats amounts in Ksh', () => {
  assert.equal(formatCurrency(12500), 'Ksh 12,500.00');
  assert.equal(formatCurrency(-450.5), '-Ksh 450.50');
});

test('normalizeKenyanPhone validates 07, 01, and +254 formats', () => {
  const localMobile = normalizeKenyanPhone('0799 383 080');
  assert.equal(localMobile.valid, true);
  assert.equal(localMobile.msisdn, '254799383080');
  assert.equal(localMobile.display, '+254 799 383 080');

  const intlMobile = normalizeKenyanPhone('+254712440819');
  assert.equal(intlMobile.valid, true);
  assert.equal(intlMobile.msisdn, '254712440819');

  const zeroOne = normalizeKenyanPhone('0112345678');
  assert.equal(zeroOne.valid, true);
  assert.equal(zeroOne.msisdn, '254112345678');

  const invalid = normalizeKenyanPhone('12345');
  assert.equal(invalid.valid, false);
});

test('generateMpesaReceiptCode produces 10-character alphanumeric code', () => {
  const code = generateMpesaReceiptCode();
  assert.match(code, /^SLK[A-Z0-9]{7}$/);
});

test('formatDisplayTime and getCurrentTimeHHMM format HH:MM times cleanly', () => {
  assert.equal(formatDisplayTime('09:35'), '9:35 AM');
  assert.equal(formatDisplayTime('14:20'), '2:20 PM');
  assert.equal(formatDisplayTime('00:05'), '12:05 AM');
  assert.equal(formatDisplayTime('12:00'), '12:00 PM');
  assert.equal(formatDisplayTime(''), '—');

  const sampleDate = new Date(2026, 11, 11, 15, 8);
  assert.equal(getCurrentTimeHHMM(sampleDate), '15:08');
});


