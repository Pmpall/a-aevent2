import { CreditCard, Download, Mail, Printer, X } from 'lucide-react';
import { CUSTOMER_SERVICE_EMAIL, CUSTOMER_SERVICE_PHONE } from '../../constants/support';
import type { Booking, Client, Invoice, Payment, Venue } from '../../types';
import { formatCurrency, formatDisplayDate, formatDisplayTime } from '../../utils/billing';
import { downloadInvoicePdf, downloadPaymentReceiptPdf } from '../../utils/pdfExport';
import { formatPaymentMethod, InvoiceStatusLabel } from '../StatusText';

interface InvoicePreviewModalProps {
  invoice: Invoice | null;
  client?: Client;
  booking?: Booking;
  venue?: Venue;
  payments: Payment[];
  onClose: () => void;
  onRecordPayment: (invoice: Invoice) => void;
  onEmailInvoice?: (invoice: Invoice) => void;
}

export function InvoicePreviewModal({
  invoice,
  client,
  booking,
  venue,
  payments,
  onClose,
  onRecordPayment,
  onEmailInvoice,
}: InvoicePreviewModalProps) {
  if (!invoice) return null;

  const invoicePayments = payments
    .filter((p) => p.invoiceId === invoice.id)
    .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-preview-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between no-print">
          <div className="flex items-center gap-3">
            <h2 id="invoice-preview-title" className="text-base font-semibold text-slate-900 font-mono">
              {invoice.invoiceNumber}
            </h2>
            <InvoiceStatusLabel status={invoice.status} />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadInvoicePdf({
                  invoice,
                  client,
                  booking,
                  venue,
                  payments,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </button>
            {onEmailInvoice && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEmailInvoice(invoice);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
              >
                <Mail className="w-3.5 h-3.5" />
                Email via Gmail
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            {invoice.status !== 'paid' && invoice.status !== 'void' && invoice.balanceDue > 0 && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRecordPayment(invoice);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                <CreditCard className="w-3.5 h-3.5" />
                Record Payment
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice preview"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-8 overflow-y-auto space-y-8">
          {/* Document Header */}
          <div className="flex flex-col sm:flex-row justify-between gap-6 pb-6 border-b border-slate-200">
            <div>
              <p className="text-lg font-bold text-slate-900 font-display">A&amp;A events</p>
              <p className="text-xs text-slate-500 mt-1">Kenya Venue Operations &amp; Event Billing</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Customer Service: {CUSTOMER_SERVICE_PHONE} · {CUSTOMER_SERVICE_EMAIL}
              </p>
            </div>
            <div className="sm:text-right space-y-1">
              <p className="text-xs font-medium text-slate-500">Invoice Number</p>
              <p className="text-lg font-semibold font-mono text-slate-900">{invoice.invoiceNumber}</p>
              <p className="text-xs text-slate-500 font-mono">
                Issued {formatDisplayDate(invoice.issueDate)} · Due {formatDisplayDate(invoice.dueDate)}
              </p>
            </div>
          </div>

          {/* Client & Event Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">Bill To</p>
              <p className="text-sm font-semibold text-slate-900">
                {client?.company || client?.name || 'Client Account'}
              </p>
              {client?.company && <p className="text-xs text-slate-700">{client.name}</p>}
              {client?.email && <p className="text-xs text-slate-500">{client.email}</p>}
              {client?.billingAddress && (
                <p className="text-xs text-slate-500 mt-1">{client.billingAddress}</p>
              )}
            </div>

            {booking && (
              <div>
                <p className="text-xs font-medium text-slate-500 mb-1">Event & Venue Reference</p>
                <p className="text-sm font-semibold text-slate-900">{booking.eventTitle}</p>
                <p className="text-xs text-slate-600">{venue?.name || 'Booked Venue'}</p>
                <p className="text-xs text-slate-500 font-mono mt-1">
                  {formatDisplayDate(booking.eventDate)} · {booking.startTime}–{booking.endTime} · {booking.guestCount} guests
                </p>
              </div>
            )}
          </div>

          {/* Line Items */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4 text-right">Qty</th>
                  <th className="py-2.5 px-4 text-right">Unit Price</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {invoice.lineItems.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 px-4 text-slate-900">{item.description}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-700">
                      {item.quantity}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-700">
                      {formatCurrency(item.unitPrice)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-medium text-slate-900">
                      {formatCurrency(item.quantity * item.unitPrice)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals & Payment History */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
            <div className="space-y-3">
              {invoice.notes && (
                <div>
                  <p className="text-xs font-medium text-slate-500 mb-1">Terms & Notes</p>
                  <p className="text-xs text-slate-600 leading-relaxed">{invoice.notes}</p>
                </div>
              )}

              {invoicePayments.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-500 mb-1.5">Applied Payments</p>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                    {invoicePayments.map((p) => (
                      <div key={p.id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <span className="text-slate-600">
                          {formatDisplayDate(p.paymentDate)}
                          {p.paymentTime ? ` · ${formatDisplayTime(p.paymentTime)}` : ''} ·{' '}
                          {formatPaymentMethod(p.method)}
                        </span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="font-mono font-medium text-emerald-700">
                            {formatCurrency(p.amount)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              downloadPaymentReceiptPdf({
                                payment: p,
                                invoice,
                                client,
                                booking,
                                venue,
                              })
                            }
                            className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 font-medium"
                          >
                            <Download className="w-3 h-3" />
                            Receipt PDF
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono">{formatCurrency(invoice.subtotal)}</span>
              </div>
              {invoice.discount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Discount</span>
                  <span className="font-mono">-{formatCurrency(invoice.discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>Tax ({invoice.taxRate}%)</span>
                <span className="font-mono">{formatCurrency(invoice.taxAmount)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between font-semibold text-slate-900">
                <span>Total</span>
                <span className="font-mono">{formatCurrency(invoice.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-xs text-emerald-700">
                <span>Amount Paid</span>
                <span className="font-mono">-{formatCurrency(invoice.amountPaid)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between text-base font-bold text-slate-900">
                <span>Balance Due</span>
                <span className="font-mono">{formatCurrency(invoice.balanceDue)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
