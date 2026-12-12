import { useState } from 'react';
import { CreditCard, Download, Eye, FileText, Mail, Search } from 'lucide-react';
import type { Booking, Client, Invoice, InvoiceStatus, Payment, PeriodFilter, Venue } from '../types';
import { formatCurrency, formatDisplayDate } from '../utils/billing';
import { filterByPeriod, getPeriodLabel } from '../utils/dateFilters';
import { downloadInvoicePdf, downloadInvoicesRecordPdf } from '../utils/pdfExport';
import { PeriodFilterBar } from './PeriodFilterBar';
import { InvoiceStatusLabel } from './StatusText';

interface InvoicesViewProps {
  invoices: Invoice[];
  clients: Client[];
  bookings: Booking[];
  venues: Venue[];
  payments: Payment[];
  onNewInvoice: () => void;
  onEditInvoice: (invoice: Invoice) => void;
  onPreviewInvoice: (invoice: Invoice) => void;
  onRecordPayment: (invoice: Invoice) => void;
  onUpdateInvoiceStatus: (invoiceId: string, status: InvoiceStatus) => void;
  onEmailInvoice?: (invoice: Invoice) => void;
}

const STATUS_TABS: { id: 'all' | InvoiceStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'draft', label: 'Draft' },
  { id: 'sent', label: 'Sent' },
  { id: 'partially_paid', label: 'Partially Paid' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'paid', label: 'Paid' },
  { id: 'void', label: 'Void' },
];

export function InvoicesView({
  invoices,
  clients,
  bookings,
  venues,
  payments,
  onNewInvoice,
  onEditInvoice,
  onPreviewInvoice,
  onRecordPayment,
  onUpdateInvoiceStatus,
  onEmailInvoice,
}: InvoicesViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [anchorDate, setAnchorDate] = useState('2026-12-11');

  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const bookingMap = new Map(bookings.map((b) => [b.id, b]));
  const venueMap = new Map(venues.map((v) => [v.id, v]));

  const filtered = filterByPeriod(invoices, (inv) => inv.issueDate, period, anchorDate)
    .filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const client = clientMap.get(inv.clientId);
        const booking = bookingMap.get(inv.bookingId);
        return (
          inv.invoiceNumber.toLowerCase().includes(q) ||
          (client?.name.toLowerCase().includes(q) ?? false) ||
          (client?.company.toLowerCase().includes(q) ?? false) ||
          (booking?.eventTitle.toLowerCase().includes(q) ?? false)
        );
      }
      return true;
    })
    .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.invoiceNumber.localeCompare(a.invoiceNumber));

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto" role="tablist" aria-label="Invoice status filter">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search invoices"
              placeholder="Search invoice #, client, event..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
        </div>
      </div>

      <PeriodFilterBar
        period={period}
        anchorDate={anchorDate}
        onPeriodChange={setPeriod}
        onAnchorDateChange={setAnchorDate}
        onDownloadPdf={() =>
          downloadInvoicesRecordPdf({
            invoices: filtered,
            clients,
            periodLabel: getPeriodLabel(period, anchorDate),
          })
        }
        downloadLabel="Download Record PDF"
      />

      {filtered.length === 0 ? (
        <div className="p-10 text-center space-y-3">
          <FileText className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm text-slate-600">No invoices found for the selected filter.</p>
          <button
            type="button"
            onClick={onNewInvoice}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            Create Invoice
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">Invoice #</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Client &amp; Event</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Issue / Due</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Total</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Paid</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Balance Due</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.map((inv) => {
                const client = clientMap.get(inv.clientId);
                const booking = bookingMap.get(inv.bookingId);
                const venue = booking ? venueMap.get(booking.venueId) : undefined;
                const canPay = inv.status !== 'void' && inv.status !== 'paid' && inv.balanceDue > 0;

                return (
                  <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onPreviewInvoice(inv)}
                        className="font-mono text-xs font-semibold text-blue-700 hover:text-blue-900"
                      >
                        {inv.invoiceNumber}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">
                        {client?.company || client?.name || 'Unknown client'}
                      </div>
                      <div className="text-xs text-slate-500">
                        {booking ? booking.eventTitle : `${inv.lineItems.length} line item${inv.lineItems.length > 1 ? 's' : ''}`}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono text-xs text-slate-700">
                        {formatDisplayDate(inv.issueDate)}
                      </div>
                      <div className="font-mono text-xs text-slate-500">
                        Due {formatDisplayDate(inv.dueDate)}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <InvoiceStatusLabel status={inv.status} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {formatCurrency(inv.totalAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-emerald-700 whitespace-nowrap">
                      {formatCurrency(inv.amountPaid)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {formatCurrency(inv.balanceDue)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onPreviewInvoice(inv)}
                          aria-label={`Preview invoice ${inv.invoiceNumber}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadInvoicePdf({
                              invoice: inv,
                              client,
                              booking,
                              venue,
                              payments,
                            })
                          }
                          aria-label={`Download PDF invoice ${inv.invoiceNumber}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                        >
                          <Download className="w-3.5 h-3.5" />
                          PDF
                        </button>
                        {onEmailInvoice && (
                          <button
                            type="button"
                            onClick={() => onEmailInvoice(inv)}
                            aria-label={`Email invoice ${inv.invoiceNumber} via Gmail`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            Gmail
                          </button>
                        )}
                        {inv.status === 'draft' && (
                          <button
                            type="button"
                            onClick={() => onUpdateInvoiceStatus(inv.id, 'sent')}
                            className="text-xs font-medium text-blue-700 hover:text-blue-900"
                          >
                            Mark Sent
                          </button>
                        )}
                        {inv.status !== 'paid' && inv.status !== 'void' && (
                          <button
                            type="button"
                            onClick={() => onEditInvoice(inv)}
                            aria-label={`Edit invoice ${inv.invoiceNumber}`}
                            className="text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            Edit
                          </button>
                        )}
                        {canPay && (
                          <button
                            type="button"
                            onClick={() => onRecordPayment(inv)}
                            aria-label={`Record payment for ${inv.invoiceNumber}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
                          >
                            <CreditCard className="w-3 h-3" />
                            Pay
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
