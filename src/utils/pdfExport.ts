import { jsPDF } from 'jspdf';
import { CUSTOMER_SERVICE_EMAIL, CUSTOMER_SERVICE_PHONE } from '../constants/support';
import type { Booking, Client, Invoice, Payment, Venue } from '../types';
import { formatCurrency, formatDisplayDate, formatDisplayTime } from './billing';

function formatMethodText(method: Payment['method']): string {
  switch (method) {
    case 'mpesa':
      return 'MPESA';
    case 'bank_transfer':
      return 'Bank Transfer (EFT)';
    case 'credit_card':
      return 'Credit Card';
    case 'wire':
      return 'Wire Transfer (RTGS)';
    case 'check':
      return 'Cheque';
    case 'cash':
      return 'Cash';
  }
}

function drawDocumentHeader(doc: jsPDF, title: string, subtitle: string, rightLabel: string, rightValue: string) {
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 32, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('A&A events', 16, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text('Kenya Venue Operations & Event Billing', 16, 18.5);
  doc.text(`Customer Service: ${CUSTOMER_SERVICE_PHONE} · ${CUSTOMER_SERVICE_EMAIL}`, 16, 24.5);

  doc.setTextColor(203, 213, 225);
  doc.setFontSize(8);
  doc.text(rightLabel.toUpperCase(), 194, 12, { align: 'right' });

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(rightValue, 194, 19, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(title, 16, 43);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text(subtitle, 16, 49);
}

function drawFooter(doc: jsPDF) {
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(16, 280, 194, 280);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `A&A events · Customer Service: ${CUSTOMER_SERVICE_PHONE} · Email: ${CUSTOMER_SERVICE_EMAIL}`,
      16,
      286
    );
    doc.text(`Page ${i} of ${pageCount}`, 194, 286, { align: 'right' });
  }
}

export function downloadPaymentReceiptPdf(params: {
  payment: Payment;
  invoice?: Invoice;
  client?: Client;
  booking?: Booking;
  venue?: Venue;
}) {
  const { payment, invoice, client, booking, venue } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const receiptNo = `RCP-${payment.id.toUpperCase()}`;

  drawDocumentHeader(
    doc,
    'Official Payment Receipt',
    'Verified transaction receipt for venue booking & event billing',
    'Receipt Number',
    receiptNo
  );

  // Two-column metadata block
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(16, 55, 178, 38, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('RECEIVED FROM', 22, 63);
  doc.text('PAYMENT DETAILS', 112, 63);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(client?.company || client?.name || 'Client Account', 22, 70);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  let leftY = 75;
  if (client?.company && client?.name) {
    doc.text(client.name, 22, leftY);
    leftY += 5;
  }
  if (client?.email) {
    doc.text(client.email, 22, leftY);
    leftY += 5;
  }
  if (client?.phone) {
    doc.text(client.phone, 22, leftY);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  const receiptTimestamp = payment.paymentTime
    ? `${formatDisplayDate(payment.paymentDate)} at ${formatDisplayTime(payment.paymentTime)}`
    : formatDisplayDate(payment.paymentDate);
  doc.text(`Date & Time: ${receiptTimestamp}`, 112, 70);
  doc.text(`Channel: ${formatMethodText(payment.method)}`, 112, 75);
  doc.text(`Reference: ${payment.reference || 'N/A'}`, 112, 80);
  doc.text(`Invoice: ${invoice?.invoiceNumber || payment.invoiceId}`, 112, 85);

  let y = 104;
  if (booking || venue) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('EVENT & VENUE REFERENCE', 16, y);
    y += 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(booking?.eventTitle || 'Venue Reservation', 16, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    const venueLine = [
      venue ? `${venue.name} (${venue.location})` : null,
      booking ? `${formatDisplayDate(booking.eventDate)} · ${booking.startTime}–${booking.endTime}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    if (venueLine) {
      doc.text(venueLine, 16, y);
      y += 8;
    }
  }

  // Payment Summary Table
  doc.setFillColor(241, 245, 249);
  doc.rect(16, y, 178, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Description', 20, y + 5.5);
  doc.text('Amount', 190, y + 5.5, { align: 'right' });

  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Payment received via ${formatMethodText(payment.method)}${payment.reference ? ` (${payment.reference})` : ''}`,
    20,
    y
  );
  doc.setFont('helvetica', 'bold');
  doc.text(formatCurrency(payment.amount), 190, y, { align: 'right' });

  y += 6;
  doc.setDrawColor(226, 232, 240);
  doc.line(16, y, 194, y);
  y += 8;

  if (invoice) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text('Invoice Total', 120, y);
    doc.text(formatCurrency(invoice.totalAmount), 190, y, { align: 'right' });
    y += 6;

    doc.text('Total Paid to Date', 120, y);
    doc.setTextColor(4, 120, 87);
    doc.text(formatCurrency(invoice.amountPaid), 190, y, { align: 'right' });
    y += 7;

    doc.setDrawColor(203, 213, 225);
    doc.line(120, y - 2, 194, y - 2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Remaining Balance Due', 120, y + 4);
    doc.text(formatCurrency(invoice.balanceDue), 190, y + 4, { align: 'right' });
    y += 14;
  }

  if (payment.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('NOTES', 16, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(doc.splitTextToSize(payment.notes, 178), 16, y);
  }

  drawFooter(doc);
  doc.save(`receipt-${invoice?.invoiceNumber || payment.id}-${payment.paymentDate}.pdf`);
}

export function downloadInvoicePdf(params: {
  invoice: Invoice;
  client?: Client;
  booking?: Booking;
  venue?: Venue;
  payments: Payment[];
}) {
  const { invoice, client, booking, venue, payments } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  drawDocumentHeader(
    doc,
    `Client Invoice ${invoice.invoiceNumber}`,
    `Issued ${formatDisplayDate(invoice.issueDate)} · Due ${formatDisplayDate(invoice.dueDate)} · Status: ${invoice.status.replace('_', ' ').toUpperCase()}`,
    'Balance Due',
    formatCurrency(invoice.balanceDue)
  );

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(16, 55, 178, 34, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('BILL TO', 22, 62);
  doc.text('EVENT & VENUE', 112, 62);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(client?.company || client?.name || 'Client Account', 22, 68);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  if (client?.email) doc.text(client.email, 22, 74);
  if (client?.phone) doc.text(client.phone, 22, 79);
  if (client?.billingAddress) doc.text(doc.splitTextToSize(client.billingAddress, 82), 22, 84);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(booking?.eventTitle || 'Standalone Billing', 112, 68);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  if (venue) doc.text(`${venue.name} · ${venue.location}`, 112, 74);
  if (booking) {
    doc.text(
      `${formatDisplayDate(booking.eventDate)} · ${booking.startTime}–${booking.endTime} (${booking.guestCount} guests)`,
      112,
      79
    );
  }

  let y = 98;
  doc.setFillColor(241, 245, 249);
  doc.rect(16, y, 178, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Description', 20, y + 5.5);
  doc.text('Qty', 124, y + 5.5, { align: 'right' });
  doc.text('Unit Price', 156, y + 5.5, { align: 'right' });
  doc.text('Total', 190, y + 5.5, { align: 'right' });
  y += 13;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  for (const item of invoice.lineItems) {
    if (y > 245) {
      doc.addPage();
      y = 20;
    }
    const descLines = doc.splitTextToSize(item.description, 96);
    doc.setTextColor(15, 23, 42);
    doc.text(descLines, 20, y);
    doc.text(String(item.quantity), 124, y, { align: 'right' });
    doc.text(formatCurrency(item.unitPrice), 156, y, { align: 'right' });
    doc.text(formatCurrency(item.quantity * item.unitPrice), 190, y, { align: 'right' });
    y += Math.max(7, descLines.length * 4.5 + 3);
    doc.setDrawColor(241, 245, 249);
    doc.line(16, y - 2, 194, y - 2);
  }

  y += 4;
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text('Subtotal', 124, y);
  doc.text(formatCurrency(invoice.subtotal), 190, y, { align: 'right' });
  y += 5.5;

  if (invoice.discount > 0) {
    doc.text('Discount', 124, y);
    doc.text(`-${formatCurrency(invoice.discount)}`, 190, y, { align: 'right' });
    y += 5.5;
  }

  doc.text(`VAT (${invoice.taxRate}%)`, 124, y);
  doc.text(formatCurrency(invoice.taxAmount), 190, y, { align: 'right' });
  y += 6;

  doc.setDrawColor(203, 213, 225);
  doc.line(124, y - 2, 194, y - 2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Invoice Total', 124, y + 3);
  doc.text(formatCurrency(invoice.totalAmount), 190, y + 3, { align: 'right' });
  y += 8.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(4, 120, 87);
  doc.text('Amount Paid', 124, y);
  doc.text(`-${formatCurrency(invoice.amountPaid)}`, 190, y, { align: 'right' });
  y += 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Balance Due', 124, y);
  doc.text(formatCurrency(invoice.balanceDue), 190, y, { align: 'right' });
  y += 10;

  const applied = payments.filter((p) => p.invoiceId === invoice.id);
  if (applied.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('APPLIED PAYMENTS', 16, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    for (const p of applied) {
      doc.text(
        `${formatDisplayDate(p.paymentDate)} · ${formatMethodText(p.method)}${p.reference ? ` (${p.reference})` : ''}`,
        16,
        y
      );
      doc.text(formatCurrency(p.amount), 190, y, { align: 'right' });
      y += 5;
    }
  }

  if (invoice.notes) {
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('NOTES & PAYMENT TERMS', 16, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(doc.splitTextToSize(invoice.notes, 178), 16, y);
  }

  drawFooter(doc);
  doc.save(`invoice-${invoice.invoiceNumber}.pdf`);
}

export function downloadBookingsRecordPdf(params: {
  bookings: Booking[];
  venues: Venue[];
  clients: Client[];
  periodLabel: string;
}) {
  const { bookings, venues, clients, periodLabel } = params;
  const venueMap = new Map(venues.map((v) => [v.id, v]));
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const totalQuoted = bookings
    .filter((b) => b.status !== 'cancelled')
    .reduce((sum, b) => sum + b.quotedTotal, 0);

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  drawDocumentHeader(
    doc,
    'Venue Bookings Record',
    `Period: ${periodLabel} · ${bookings.length} reservation${bookings.length === 1 ? '' : 's'}`,
    'Total Quoted',
    formatCurrency(totalQuoted)
  );

  let y = 58;
  doc.setFillColor(241, 245, 249);
  doc.rect(16, y, 178, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Date & Time', 18, y + 5.5);
  doc.text('Event & Client', 52, y + 5.5);
  doc.text('Venue', 112, y + 5.5);
  doc.text('Status', 150, y + 5.5);
  doc.text('Quote', 192, y + 5.5, { align: 'right' });
  y += 12;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);

  for (const b of bookings) {
    if (y > 268) {
      doc.addPage();
      y = 20;
    }
    const venue = venueMap.get(b.venueId);
    const client = clientMap.get(b.clientId);
    doc.setTextColor(15, 23, 42);
    doc.text(`${b.eventDate}`, 18, y);
    doc.setTextColor(100, 116, 139);
    doc.text(`${b.startTime}–${b.endTime}`, 18, y + 4);

    doc.setTextColor(15, 23, 42);
    doc.text(b.eventTitle.slice(0, 32), 52, y);
    doc.setTextColor(100, 116, 139);
    doc.text((client?.company || client?.name || 'Client').slice(0, 32), 52, y + 4);

    doc.setTextColor(51, 65, 85);
    doc.text((venue?.name || 'Venue').slice(0, 22), 112, y);
    doc.text(b.status.toUpperCase(), 150, y);
    doc.setTextColor(15, 23, 42);
    doc.text(formatCurrency(b.quotedTotal), 192, y, { align: 'right' });

    y += 10;
    doc.setDrawColor(241, 245, 249);
    doc.line(16, y - 3, 194, y - 3);
  }

  drawFooter(doc);
  doc.save(`aa-events-bookings-record.pdf`);
}

export function downloadInvoicesRecordPdf(params: {
  invoices: Invoice[];
  clients: Client[];
  periodLabel: string;
}) {
  const { invoices, clients, periodLabel } = params;
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const totalInvoiced = invoices
    .filter((i) => i.status !== 'void')
    .reduce((sum, i) => sum + i.totalAmount, 0);

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  drawDocumentHeader(
    doc,
    'Client Invoices Record',
    `Period: ${periodLabel} · ${invoices.length} invoice${invoices.length === 1 ? '' : 's'}`,
    'Total Invoiced',
    formatCurrency(totalInvoiced)
  );

  let y = 58;
  doc.setFillColor(241, 245, 249);
  doc.rect(16, y, 178, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Invoice #', 18, y + 5.5);
  doc.text('Issue / Due', 50, y + 5.5);
  doc.text('Client', 86, y + 5.5);
  doc.text('Status', 132, y + 5.5);
  doc.text('Total', 164, y + 5.5, { align: 'right' });
  doc.text('Balance', 192, y + 5.5, { align: 'right' });
  y += 12;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  for (const inv of invoices) {
    if (y > 268) {
      doc.addPage();
      y = 20;
    }
    const client = clientMap.get(inv.clientId);
    doc.setTextColor(15, 23, 42);
    doc.text(inv.invoiceNumber, 18, y);
    doc.setTextColor(71, 85, 105);
    doc.text(`${inv.issueDate} / ${inv.dueDate}`, 50, y);
    doc.text((client?.company || client?.name || 'Client').slice(0, 24), 86, y);
    doc.text(inv.status.replace('_', ' ').toUpperCase(), 132, y);
    doc.setTextColor(15, 23, 42);
    doc.text(formatCurrency(inv.totalAmount), 164, y, { align: 'right' });
    doc.text(formatCurrency(inv.balanceDue), 192, y, { align: 'right' });

    y += 8;
    doc.setDrawColor(241, 245, 249);
    doc.line(16, y - 2.5, 194, y - 2.5);
  }

  drawFooter(doc);
  doc.save(`aa-events-invoices-record.pdf`);
}

export function downloadPaymentsRecordPdf(params: {
  payments: Payment[];
  invoices: Invoice[];
  clients: Client[];
  periodLabel: string;
}) {
  const { payments, invoices, clients, periodLabel } = params;
  const invoiceMap = new Map(invoices.map((i) => [i.id, i]));
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const totalCollected = payments.reduce((sum, p) => sum + p.amount, 0);

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  drawDocumentHeader(
    doc,
    'Payments Ledger Record',
    `Period: ${periodLabel} · ${payments.length} payment${payments.length === 1 ? '' : 's'}`,
    'Total Collected',
    formatCurrency(totalCollected)
  );

  let y = 58;
  doc.setFillColor(241, 245, 249);
  doc.rect(16, y, 178, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Date & Time', 18, y + 5.5);
  doc.text('Invoice #', 54, y + 5.5);
  doc.text('Client', 86, y + 5.5);
  doc.text('Method & Ref', 128, y + 5.5);
  doc.text('Amount', 192, y + 5.5, { align: 'right' });
  y += 12;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  for (const pay of payments) {
    if (y > 268) {
      doc.addPage();
      y = 20;
    }
    const inv = invoiceMap.get(pay.invoiceId);
    const client = clientMap.get(pay.clientId);
    const timeSuffix = pay.paymentTime ? ` ${pay.paymentTime}` : '';
    doc.setTextColor(15, 23, 42);
    doc.text(`${pay.paymentDate}${timeSuffix}`, 18, y);
    doc.text(inv?.invoiceNumber || pay.invoiceId, 54, y);
    doc.text((client?.company || client?.name || 'Client').slice(0, 22), 86, y);
    doc.setTextColor(71, 85, 105);
    doc.text(`${formatMethodText(pay.method)} ${pay.reference ? `· ${pay.reference}` : ''}`.slice(0, 26), 128, y);
    doc.setTextColor(4, 120, 87);
    doc.text(formatCurrency(pay.amount), 192, y, { align: 'right' });

    y += 8;
    doc.setDrawColor(241, 245, 249);
    doc.line(16, y - 2.5, 194, y - 2.5);
  }

  drawFooter(doc);
  doc.save(`aa-events-payments-record.pdf`);
}
