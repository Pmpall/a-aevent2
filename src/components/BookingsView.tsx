import { useState } from 'react';
import { Building2, Calendar, Edit2, FileText, Plus, Search, Users } from 'lucide-react';
import type { Booking, BookingStatus, Client, Invoice, PeriodFilter, Venue } from '../types';
import { formatCurrency, formatDisplayDate } from '../utils/billing';
import { filterByPeriod, getPeriodLabel } from '../utils/dateFilters';
import { downloadBookingsRecordPdf } from '../utils/pdfExport';
import { PeriodFilterBar } from './PeriodFilterBar';
import { BookingStatusLabel, VenueStatusLabel } from './StatusText';

interface BookingsViewProps {
  venues: Venue[];
  clients: Client[];
  bookings: Booking[];
  invoices: Invoice[];
  canCreateInvoice?: boolean;
  onNewBooking: (preselectedVenueId?: string) => void;
  onEditBooking: (booking: Booking) => void;
  onUpdateBookingStatus: (bookingId: string, status: BookingStatus) => void;
  onCreateInvoiceFromBooking: (booking: Booking) => void;
  onPreviewInvoice: (invoice: Invoice) => void;
  onNewVenue: () => void;
  onEditVenue: (venue: Venue) => void;
}

const STATUS_FILTERS: { id: 'all' | BookingStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'pending', label: 'Pending' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

export function BookingsView({
  venues,
  clients,
  bookings,
  invoices,
  canCreateInvoice = true,
  onNewBooking,
  onEditBooking,
  onUpdateBookingStatus,
  onCreateInvoiceFromBooking,
  onPreviewInvoice,
  onNewVenue,
  onEditVenue,
}: BookingsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BookingStatus>('all');
  const [venueFilter, setVenueFilter] = useState<string>('all');
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [anchorDate, setAnchorDate] = useState('2026-12-18');
  const [viewMode, setViewMode] = useState<'table' | 'schedule'>('table');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const venueMap = new Map(venues.map((v) => [v.id, v]));
  const clientMap = new Map(clients.map((c) => [c.id, c]));

  const filteredBookings = filterByPeriod(bookings, (b) => b.eventDate, period, anchorDate)
    .filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (venueFilter !== 'all' && b.venueId !== venueFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const venueName = venueMap.get(b.venueId)?.name.toLowerCase() ?? '';
        const clientName = clientMap.get(b.clientId)?.name.toLowerCase() ?? '';
        const companyName = clientMap.get(b.clientId)?.company.toLowerCase() ?? '';
        return (
          b.eventTitle.toLowerCase().includes(q) ||
          b.eventType.toLowerCase().includes(q) ||
          venueName.includes(q) ||
          clientName.includes(q) ||
          companyName.includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.startTime.localeCompare(b.startTime));

  // Group bookings by date for schedule view
  const bookingsByDate = filteredBookings.reduce<Record<string, Booking[]>>((acc, b) => {
    if (!acc[b.eventDate]) acc[b.eventDate] = [];
    acc[b.eventDate].push(b);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      {/* Venues Portfolio Section */}
      <section aria-label="Managed venues">
        <div className="flex items-center justify-between gap-4 mb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Venue Portfolio</h2>
            <p className="text-xs text-slate-500">Select a space to check availability or create a new reservation</p>
          </div>
          <button
            type="button"
            onClick={onNewVenue}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Venue
          </button>
        </div>

        {venues.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <p className="text-sm text-slate-600 mb-3">No venues configured yet.</p>
            <button
              type="button"
              onClick={onNewVenue}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Add First Venue
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {venues.map((venue) => {
              const activeCount = bookings.filter(
                (b) => b.venueId === venue.id && (b.status === 'confirmed' || b.status === 'pending')
              ).length;
              const isSelected = venueFilter === venue.id;
              return (
                <article
                  key={venue.id}
                  className={`bg-white border rounded-xl overflow-hidden flex flex-col transition-colors ${
                    isSelected ? 'border-blue-600 ring-1 ring-blue-600/20' : 'border-slate-200'
                  }`}
                >
                  <div className="aspect-[4/3] bg-slate-100 relative overflow-hidden">
                    {venue.imageUrl && !brokenImages[venue.id] ? (
                      <img
                        src={venue.imageUrl}
                        alt={venue.name}
                        referrerPolicy="no-referrer"
                        onError={() => setBrokenImages((prev) => ({ ...prev, [venue.id]: true }))}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500 p-4">
                        <Building2 className="w-8 h-8 mb-2" />
                        <span className="text-xs font-medium text-center">{venue.name}</span>
                      </div>
                    )}
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 leading-snug">{venue.name}</h3>
                        <button
                          type="button"
                          onClick={() => onEditVenue(venue)}
                          aria-label={`Edit venue ${venue.name}`}
                          className="p-1 text-slate-400 hover:text-slate-700 rounded shrink-0"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="truncate">{venue.location}</span>
                        <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-slate-600">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          {venue.capacity} cap
                        </span>
                      </div>
                      <div className="text-xs font-mono font-medium text-slate-700 pt-0.5">
                        Ksh {venue.hourlyRate.toLocaleString()}/hr · Ksh {venue.dayRate.toLocaleString()}/day
                      </div>
                      {venue.amenities.length > 0 && (
                        <p className="text-xs text-slate-500 truncate">
                          {venue.amenities.join(' · ')}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <VenueStatusLabel status={venue.status} />
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setVenueFilter(isSelected ? 'all' : venue.id)}
                          className="font-medium text-slate-700 hover:text-blue-700 whitespace-nowrap"
                        >
                          {isSelected ? 'Show all' : `${activeCount} active`}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNewBooking(venue.id)}
                        disabled={venue.status === 'maintenance'}
                        aria-label={`Book ${venue.name}`}
                        className="px-2.5 py-1 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                      >
                        Book Space
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Bookings Ledger Section */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center flex-wrap gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="tablist" aria-label="Booking status filter">
              {STATUS_FILTERS.map((tab) => (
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

            <select
              aria-label="Filter by venue"
              value={venueFilter}
              onChange={(e) => setVenueFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="all">All Venues</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search bookings"
                placeholder="Search event, venue, or client..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode('schedule')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'schedule' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Timeline
              </button>
            </div>
          </div>
        </div>

        <PeriodFilterBar
          period={period}
          anchorDate={anchorDate}
          onPeriodChange={setPeriod}
          onAnchorDateChange={setAnchorDate}
          onDownloadPdf={() =>
            downloadBookingsRecordPdf({
              bookings: filteredBookings,
              venues,
              clients,
              periodLabel: getPeriodLabel(period, anchorDate),
            })
          }
          downloadLabel="Download Record PDF"
        />

        {filteredBookings.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Calendar className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">No bookings match your current filters.</p>
            <button
              type="button"
              onClick={() => onNewBooking()}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Create New Booking
            </button>
          </div>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Date & Slot</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Event</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Venue</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Client</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Quoted Total</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredBookings.map((booking) => {
                  const venue = venueMap.get(booking.venueId);
                  const client = clientMap.get(booking.clientId);
                  const linkedInvoice = invoices.find(
                    (i) => i.bookingId === booking.id && i.status !== 'void'
                  );
                  return (
                    <tr key={booking.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-xs font-medium text-slate-900">
                          {formatDisplayDate(booking.eventDate)}
                        </div>
                        <div className="font-mono text-xs text-slate-500">
                          {booking.startTime}–{booking.endTime}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{booking.eventTitle}</div>
                        <div className="text-xs text-slate-500">
                          {booking.eventType} · {booking.guestCount} guests
                          {booking.allocations && booking.allocations.length > 0
                            ? ` · ${booking.allocations.length} resource${
                                booking.allocations.length > 1 ? 's' : ''
                              }`
                            : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {venue?.name || 'Unknown venue'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-medium text-slate-900">
                          {client?.company || client?.name || 'Unknown'}
                        </div>
                        <div className="text-xs text-slate-500">{client?.name}</div>
                      </td>
                      <td className="py-3 px-4">
                        <BookingStatusLabel status={booking.status} />
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(booking.quotedTotal)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {linkedInvoice ? (
                            <button
                              type="button"
                              onClick={() => onPreviewInvoice(linkedInvoice)}
                              className="text-xs font-medium text-blue-700 hover:text-blue-900"
                            >
                              {linkedInvoice.invoiceNumber}
                            </button>
                          ) : (
                            canCreateInvoice &&
                            booking.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => onCreateInvoiceFromBooking(booking)}
                                aria-label={`Create invoice for ${booking.eventTitle}`}
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                Invoice
                              </button>
                            )
                          )}
                          {booking.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => onUpdateBookingStatus(booking.id, 'confirmed')}
                              className="text-xs font-medium text-emerald-700 hover:text-emerald-900"
                            >
                              Confirm
                            </button>
                          )}
                          {booking.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => onEditBooking(booking)}
                              aria-label={`Edit booking ${booking.eventTitle}`}
                              className="text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              Edit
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
        ) : (
          <div className="divide-y divide-slate-200">
            {Object.entries(bookingsByDate).map(([dateStr, dayBookings]) => (
              <div key={dateStr} className="p-5 flex flex-col md:flex-row gap-4">
                <div className="md:w-44 shrink-0">
                  <p className="font-mono text-sm font-semibold text-slate-900">
                    {formatDisplayDate(dateStr)}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {dayBookings.length} reservation{dayBookings.length > 1 ? 's' : ''}
                  </p>
                </div>
                <div className="flex-1 divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {dayBookings.map((b) => {
                    const venue = venueMap.get(b.venueId);
                    const client = clientMap.get(b.clientId);
                    return (
                      <div key={b.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono font-medium text-slate-900">
                              {b.startTime}–{b.endTime}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{venue?.name}</span>
                            <span aria-hidden="true">·</span>
                            <BookingStatusLabel status={b.status} />
                          </div>
                          <p className="text-sm font-medium text-slate-900 mt-1">{b.eventTitle}</p>
                          <p className="text-xs text-slate-500">
                            {client?.company || client?.name} · {b.guestCount} guests
                          </p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {formatCurrency(b.quotedTotal)}
                          </span>
                          {b.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => onEditBooking(b)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
