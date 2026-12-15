import React, { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { Booking, Client, Invoice, InvoiceLineItem, InvoiceStatus, Venue } from '../../types';
import {
  calculateInvoiceTotals,
  createId,
  formatCurrency,
  generateNextInvoiceNumber,
  roundCurrency,
} from '../../utils/billing';
import { calculateAllocationsTotal } from '../../utils/resources';

function buildLineItemsForBooking(bk: Booking, venue?: Venue): InvoiceLineItem[] {
  const allocations = bk.allocations ?? [];
  const allocationsTotal = calculateAllocationsTotal(allocations);
  const venuePortion = roundCurrency(Math.max(0, bk.quotedTotal - allocationsTotal));
  return [
    ...(venuePortion > 0 || allocations.length === 0
      ? [
          {
            id: createId('li'),
            description: `${venue?.name || 'Venue Rental'} — ${bk.eventTitle} (${bk.startTime}–${bk.endTime})`,
            quantity: 1,
            unitPrice: allocations.length === 0 ? bk.quotedTotal : venuePortion,
          },
        ]
      : []),
    ...allocations.map((alloc) => ({
      id: createId('li'),
      description: `${
        alloc.category === 'vendor' ? 'Vendor' : alloc.category === 'staff' ? 'Staff' : 'Equipment'
      } · ${alloc.resourceName}`,
      quantity: alloc.quantity,
      unitPrice: alloc.unitRate,
    })),
  ];
}

interface InvoiceModalProps {
  open: boolean;
  invoice: Invoice | null;
  preselectedBooking?: Booking | null;
  preselectedClientId?: string;
  clients: Client[];
  bookings: Booking[];
  venues: Venue[];
  existingInvoices: Invoice[];
  onClose: () => void;
  onSave: (payload: Omit<Invoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }) => Promise<void>;
}

export function InvoiceModal({
  open,
  invoice,
  preselectedBooking,
  preselectedClientId,
  clients,
  bookings,
  venues,
  existingInvoices,
  onClose,
  onSave,
}: InvoiceModalProps) {
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [clientId, setClientId] = useState('');
  const [bookingId, setBookingId] = useState('');
  const [issueDate, setIssueDate] = useState('2026-12-11');
  const [dueDate, setDueDate] = useState('2026-12-25');
  const [lineItems, setLineItems] = useState<InvoiceLineItem[]>([]);
  const [taxRate, setTaxRate] = useState(16);
  const [discount, setDiscount] = useState(0);
  const [status, setStatus] = useState<InvoiceStatus>('sent');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const venueMap = new Map(venues.map((v) => [v.id, v]));

  useEffect(() => {
    if (!open) return;
    if (invoice) {
      setInvoiceNumber(invoice.invoiceNumber);
      setClientId(invoice.clientId);
      setBookingId(invoice.bookingId);
      setIssueDate(invoice.issueDate);
      setDueDate(invoice.dueDate);
      setLineItems(invoice.lineItems.map((li) => ({ ...li })));
      setTaxRate(invoice.taxRate);
      setDiscount(invoice.discount);
      setStatus(invoice.status);
      setNotes(invoice.notes);
    } else if (preselectedBooking) {
      const venue = venueMap.get(preselectedBooking.venueId);
      setInvoiceNumber(generateNextInvoiceNumber(existingInvoices));
      setClientId(preselectedBooking.clientId);
      setBookingId(preselectedBooking.id);
      setIssueDate('2026-12-11');
      setDueDate(preselectedBooking.eventDate);
      setLineItems(buildLineItemsForBooking(preselectedBooking, venue));
      setTaxRate(16);
      setDiscount(0);
      setStatus('sent');
      setNotes('50% deposit due upon receipt; balance due prior to event load-in.');
    } else {
      setInvoiceNumber(generateNextInvoiceNumber(existingInvoices));
      setClientId(preselectedClientId || clients[0]?.id || '');
      setBookingId('');
      setIssueDate('2026-12-11');
      setDueDate('2026-12-25');
      setLineItems([
        {
          id: createId('li'),
          description: 'Venue Space Rental',
          quantity: 1,
          unitPrice: 75000,
        },
      ]);
      setTaxRate(16);
      setDiscount(0);
      setStatus('sent');
      setNotes('Net-14 payment terms.');
    }
    setError(null);
  }, [open, invoice, preselectedBooking, preselectedClientId, clients, existingInvoices]);

  if (!open) return null;

  const totals = calculateInvoiceTotals(lineItems, taxRate, discount);
  const amountPaid = invoice ? invoice.amountPaid : 0;
  const balanceDue = roundCurrency(Math.max(0, totals.totalAmount - amountPaid));

  const addLineItem = () => {
    if (lineItems.length >= 30) return;
    setLineItems((prev) => [
      ...prev,
      { id: createId('li'), description: '', quantity: 1, unitPrice: 0 },
    ]);
  };

  const updateLineItem = (id: string, field: keyof InvoiceLineItem, value: string | number) => {
    setLineItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const removeLineItem = (id: string) => {
    if (lineItems.length <= 1) return;
    setLineItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleBookingLinkChange = (newBookingId: string) => {
    setBookingId(newBookingId);
    const bk = bookings.find((b) => b.id === newBookingId);
    if (bk && !invoice) {
      setClientId(bk.clientId);
      const venue = venueMap.get(bk.venueId);
      setLineItems(buildLineItemsForBooking(bk, venue));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!clientId) {
      setError('Please select a client.');
      return;
    }
    const validItems = lineItems.filter((li) => li.description.trim().length > 0);
    if (validItems.length === 0) {
      setError('Add at least one line item with a description.');
      return;
    }

    const derivedStatus: InvoiceStatus =
      status === 'void'
        ? 'void'
        : totals.totalAmount > 0 && balanceDue <= 0
          ? 'paid'
          : amountPaid > 0 && balanceDue > 0
            ? 'partially_paid'
            : status;

    setSaving(true);
    try {
      await onSave({
        id: invoice?.id,
        invoiceNumber: invoiceNumber.trim() || generateNextInvoiceNumber(existingInvoices),
        bookingId,
        clientId,
        issueDate,
        dueDate,
        lineItems: validItems,
        taxRate: Math.min(100, Math.max(0, Number(taxRate) || 0)),
        discount: totals.discount,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        amountPaid,
        balanceDue,
        status: derivedStatus,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save invoice.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="invoice-modal-title" className="text-base font-semibold text-slate-900">
              {invoice ? `Edit Invoice ${invoice.invoiceNumber}` : 'Create Client Invoice'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Itemized charges, tax rate, and payment terms
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invoice dialog"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="inv-num" className="block text-xs font-medium text-slate-700 mb-1">
                Invoice Number
              </label>
              <input
                id="inv-num"
                type="text"
                required
                readOnly={Boolean(invoice)}
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="inv-client" className="block text-xs font-medium text-slate-700 mb-1">
                Client
              </label>
              <select
                id="inv-client"
                required
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.company ? `${c.company} (${c.name})` : c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="inv-booking" className="block text-xs font-medium text-slate-700 mb-1">
                Linked Booking (Optional)
              </label>
              <select
                id="inv-booking"
                value={bookingId}
                onChange={(e) => handleBookingLinkChange(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Standalone Invoice</option>
                {bookings
                  .filter((b) => b.status !== 'cancelled')
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.eventTitle} ({b.eventDate})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="inv-issue" className="block text-xs font-medium text-slate-700 mb-1">
                Issue Date
              </label>
              <input
                id="inv-issue"
                type="date"
                required
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="inv-due" className="block text-xs font-medium text-slate-700 mb-1">
                Due Date
              </label>
              <input
                id="inv-due"
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="inv-status" className="block text-xs font-medium text-slate-700 mb-1">
                Invoice Status
              </label>
              <select
                id="inv-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as InvoiceStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="draft">Draft</option>
                <option value="sent">Sent</option>
                <option value="overdue">Overdue</option>
                <option value="void">Void</option>
              </select>
            </div>
          </div>

          {/* Line Items Builder */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">Line Items</span>
              <button
                type="button"
                onClick={addLineItem}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Line Item
              </button>
            </div>
            <div className="divide-y divide-slate-200">
              {lineItems.map((item, idx) => (
                <div key={item.id} className="p-3 grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-12 sm:col-span-6">
                    <label htmlFor={`li-desc-${idx}`} className="sr-only">
                      Item {idx + 1} description
                    </label>
                    <input
                      id={`li-desc-${idx}`}
                      type="text"
                      required
                      placeholder="Description (e.g., Venue Rental, AV rig)"
                      value={item.description}
                      onChange={(e) => updateLineItem(item.id, 'description', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label htmlFor={`li-qty-${idx}`} className="sr-only">
                      Item {idx + 1} quantity
                    </label>
                    <input
                      id={`li-qty-${idx}`}
                      type="number"
                      min={0}
                      step="1"
                      value={item.quantity}
                      onChange={(e) => updateLineItem(item.id, 'quantity', Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-200 rounded-md text-right"
                    />
                  </div>
                  <div className="col-span-5 sm:col-span-3">
                    <label htmlFor={`li-price-${idx}`} className="sr-only">
                      Item {idx + 1} unit price
                    </label>
                    <input
                      id={`li-price-${idx}`}
                      type="number"
                      min={0}
                      step="0.01"
                      value={item.unitPrice}
                      onChange={(e) => updateLineItem(item.id, 'unitPrice', Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-200 rounded-md text-right"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeLineItem(item.id)}
                      disabled={lineItems.length <= 1}
                      aria-label={`Remove line item ${idx + 1}`}
                      className="p-1.5 text-slate-400 hover:text-red-700 disabled:opacity-30"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="inv-tax" className="block text-xs font-medium text-slate-700 mb-1">
                    Tax Rate (%)
                  </label>
                  <input
                    id="inv-tax"
                    type="number"
                    min={0}
                    max={100}
                    step="0.1"
                    value={taxRate}
                    onChange={(e) => setTaxRate(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="inv-discount" className="block text-xs font-medium text-slate-700 mb-1">
                    Discount (Ksh)
                  </label>
                  <input
                    id="inv-discount"
                    type="number"
                    min={0}
                    step="0.01"
                    value={discount}
                    onChange={(e) => setDiscount(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="inv-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  Invoice Terms & Notes
                </label>
                <textarea
                  id="inv-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono">{formatCurrency(totals.subtotal)}</span>
              </div>
              {totals.discount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Discount</span>
                  <span className="font-mono">-{formatCurrency(totals.discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Tax ({taxRate}%)</span>
                <span className="font-mono">{formatCurrency(totals.taxAmount)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between font-semibold text-slate-900">
                <span>Invoice Total</span>
                <span className="font-mono">{formatCurrency(totals.totalAmount)}</span>
              </div>
              {amountPaid > 0 && (
                <div className="flex justify-between text-xs text-emerald-700">
                  <span>Previously Paid</span>
                  <span className="font-mono">-{formatCurrency(amountPaid)}</span>
                </div>
              )}
              <div className="flex justify-between text-xs font-semibold text-slate-700">
                <span>Balance Due</span>
                <span className="font-mono">{formatCurrency(balanceDue)}</span>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : invoice ? 'Save Invoice' : 'Issue Invoice'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
