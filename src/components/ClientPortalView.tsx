import { useState } from 'react';
import {
  Building2,
  Calculator,
  Calendar,
  CreditCard,
  Download,
  Eye,
  FileText,
  Lock,
  LogIn,
  Mail,
  MapPin,
  Phone,
  Receipt,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { CUSTOMER_SERVICE_EMAIL, CUSTOMER_SERVICE_PHONE } from '../constants/support';
import type {
  Booking,
  Client,
  ClientAccount,
  ClientSection,
  Invoice,
  Payment,
  PeriodFilter,
  Venue,
} from '../types';
import {
  calculateBookingQuote,
  formatCurrency,
  formatDisplayDate,
  formatDisplayTime,
  getBookedSlotsForVenueDate,
} from '../utils/billing';
import { filterByPeriod, getPeriodLabel } from '../utils/dateFilters';
import {
  downloadBookingsRecordPdf,
  downloadInvoicePdf,
  downloadInvoicesRecordPdf,
  downloadPaymentReceiptPdf,
  downloadPaymentsRecordPdf,
} from '../utils/pdfExport';
import { PeriodFilterBar } from './PeriodFilterBar';
import { BookingStatusLabel, formatPaymentMethod, InvoiceStatusLabel, VenueStatusLabel } from './StatusText';

interface ClientPortalViewProps {
  section: ClientSection;
  venues: Venue[];
  clients: Client[];
  bookings: Booking[];
  scheduleSlots: Booking[];
  invoices: Invoice[];
  payments: Payment[];
  currentAccount: ClientAccount | null;
  welcomeAccount?: ClientAccount | null;
  onDismissWelcome?: () => void;
  onNavigate: (section: ClientSection) => void;
  onRequireAuth: (reason: string, onAfterAuth?: () => void) => void;
  onBookVenue: (venueId?: string) => void;
  onPreviewInvoice: (invoice: Invoice) => void;
  onPayInvoice: (invoice: Invoice) => void;
  gmailSlot?: React.ReactNode;
}

type CityFilter = 'all' | 'Nairobi' | 'Mombasa';

export function ClientPortalView({
  section,
  venues,
  clients,
  bookings,
  scheduleSlots,
  invoices,
  payments,
  currentAccount,
  welcomeAccount,
  onDismissWelcome,
  onNavigate,
  onRequireAuth,
  onBookVenue,
  onPreviewInvoice,
  onPayInvoice,
  gmailSlot,
}: ClientPortalViewProps) {
  const [selectedDate, setSelectedDate] = useState('2026-12-18');
  const [cityFilter, setCityFilter] = useState<CityFilter>('all');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [estimatorOpenId, setEstimatorOpenId] = useState<string | null>(null);
  const [estimatorHours, setEstimatorHours] = useState<number>(4);

  // Period filters for client records
  const [bookingPeriod, setBookingPeriod] = useState<PeriodFilter>('all');
  const [bookingAnchor, setBookingAnchor] = useState('2026-12-18');
  const [invoicePeriod, setInvoicePeriod] = useState<PeriodFilter>('all');
  const [invoiceAnchor, setInvoiceAnchor] = useState('2026-12-11');
  const [paymentPeriod, setPaymentPeriod] = useState<PeriodFilter>('all');
  const [paymentAnchor, setPaymentAnchor] = useState('2026-12-11');

  const venueMap = new Map(venues.map((v) => [v.id, v]));
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const bookingMap = new Map(bookings.map((b) => [b.id, b]));
  const invoiceMap = new Map(invoices.map((i) => [i.id, i]));

  const myClient = currentAccount ? clientMap.get(currentAccount.clientId) : undefined;
  const myBookings = currentAccount
    ? bookings.filter((b) => b.clientId === currentAccount.clientId)
    : [];
  const myInvoices = currentAccount
    ? invoices.filter((i) => i.clientId === currentAccount.clientId)
    : [];
  const myPayments = currentAccount
    ? payments.filter((p) => p.clientId === currentAccount.clientId)
    : [];

  const nairobiCount = venues.filter((v) => v.location.toLowerCase().includes('nairobi')).length;
  const mombasaCount = venues.filter((v) => v.location.toLowerCase().includes('mombasa')).length;

  const filteredVenues = venues.filter((v) => {
    if (cityFilter === 'all') return true;
    return v.location.toLowerCase().includes(cityFilter.toLowerCase());
  });

  const filteredBookings = filterByPeriod(
    myBookings,
    (b) => b.eventDate,
    bookingPeriod,
    bookingAnchor
  ).sort((a, b) => b.eventDate.localeCompare(a.eventDate));

  const filteredInvoices = filterByPeriod(
    myInvoices,
    (i) => i.issueDate,
    invoicePeriod,
    invoiceAnchor
  ).sort((a, b) => b.issueDate.localeCompare(a.issueDate));

  const filteredPayments = filterByPeriod(
    myPayments,
    (p) => p.paymentDate,
    paymentPeriod,
    paymentAnchor
  ).sort((a, b) => {
    const dateDiff = b.paymentDate.localeCompare(a.paymentDate);
    if (dateDiff !== 0) return dateDiff;
    return (b.paymentTime || '00:00').localeCompare(a.paymentTime || '00:00');
  });

  const renderLockedGate = (serviceName: string, description: string) => (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="bg-white border border-slate-200 rounded-2xl p-10 text-center max-w-xl mx-auto space-y-4 shadow-xs"
    >
      <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto">
        <Lock className="w-5 h-5 text-slate-700" />
      </div>
      <div>
        <h2 className="text-base font-semibold text-slate-900 font-display">
          Sign in to access {serviceName}
        </h2>
        <p className="text-sm text-slate-600 mt-1">{description}</p>
      </div>
      <div className="pt-1">
        <button
          type="button"
          onClick={() => onRequireAuth(`Sign in or register an account to access ${serviceName}.`)}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
        >
          <LogIn className="w-3.5 h-3.5" />
          Sign In / Create Account
        </button>
      </div>
    </motion.section>
  );

  const renderWelcomeBanner = () => {
    if (!welcomeAccount || !currentAccount || welcomeAccount.id !== currentAccount.id) {
      return null;
    }
    return (
      <motion.section
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        role="status"
        aria-live="polite"
        className="bg-emerald-50 border border-emerald-200 rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="space-y-0.5">
            <h2 className="text-sm font-bold text-emerald-950 font-display">
              Welcome to A&amp;A events, {welcomeAccount.name}!
            </h2>
            <p className="text-xs text-emerald-900 leading-relaxed">
              Karibu! Your client account (<span className="font-mono">{welcomeAccount.email}</span>) is now active. Browse our 10 Nairobi &amp; Mombasa venues, reserve dates conflict-free, and manage your bookings and billing seamlessly.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onBookVenue()}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
          >
            Book a Venue
          </button>
          {onDismissWelcome && (
            <button
              type="button"
              onClick={onDismissWelcome}
              aria-label="Dismiss welcome message"
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 rounded-lg transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Dismiss
            </button>
          )}
        </div>
      </motion.section>
    );
  };

  if (section === 'browse') {
    return (
      <div className="space-y-6">
        {renderWelcomeBanner()}
        {/* Vibrant Kenyan Hospitality Hero Banner */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 text-white rounded-2xl p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-sm"
        >
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Nairobi &amp; Mombasa Premier Venues · Instant Conflict Check</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight font-display [text-wrap:balance]">
              Curated Kenyan Event Spaces, Effortless Booking &amp; Billing
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Explore signature conservatories, timber lofts, and coastal courtyards with transparent Ksh rates, real-time slot protection, and instant online invoicing &amp; payment tracking.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-300">
              <a
                href={`tel:${CUSTOMER_SERVICE_PHONE}`}
                className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
              >
                <Phone className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  Customer Service: <strong className="font-mono text-white">{CUSTOMER_SERVICE_PHONE}</strong>
                </span>
              </a>
              <a
                href={`mailto:${CUSTOMER_SERVICE_EMAIL}`}
                className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
              >
                <Mail className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-white">{CUSTOMER_SERVICE_EMAIL}</span>
              </a>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 flex-wrap">
            {currentAccount ? (
              <div className="bg-white/10 border border-white/15 rounded-xl p-3.5 flex items-center gap-4">
                <div className="text-xs">
                  <p className="font-semibold text-white">
                    {currentAccount.company || currentAccount.name}
                  </p>
                  <p className="text-slate-300">{currentAccount.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('my_bookings')}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-900 bg-white rounded-lg hover:bg-emerald-50 transition-colors whitespace-nowrap"
                >
                  My Bookings ({myBookings.length})
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onRequireAuth('Create a free client account or sign in to reserve a venue and manage your billing.')
                }
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-900 bg-emerald-400 rounded-lg hover:bg-emerald-300 transition-colors shadow-xs"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In / Create Account to Book
              </button>
            )}
          </div>
        </motion.section>

        {/* City Filter + Live Date Availability Strip */}
        <section className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-900 mr-1">Filter City:</span>
            {(['all', 'Nairobi', 'Mombasa'] as CityFilter[]).map((city) => {
              const active = cityFilter === city;
              const label =
                city === 'all'
                  ? `All Kenyan Venues (${venues.length})`
                  : city === 'Nairobi'
                  ? `Nairobi (${nairobiCount})`
                  : `Mombasa (${mombasaCount})`;
              return (
                <button
                  key={city}
                  type="button"
                  onClick={() => setCityFilter(city)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5">
            <label htmlFor="portal-avail-date" className="text-xs font-medium text-slate-600">
              Live Slot Check:
            </label>
            <input
              id="portal-avail-date"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-white"
            />
          </div>
        </section>

        {/* Interactive Venue Grid */}
        <section aria-label="Available Kenyan venues" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {filteredVenues.map((venue, idx) => {
            const bookedOnDate = getBookedSlotsForVenueDate(venue.id, selectedDate, scheduleSlots);
            const isEstimating = estimatorOpenId === venue.id;
            const estimatedEndHour = Math.min(23, 9 + estimatorHours);
            const estQuote = calculateBookingQuote(
              venue,
              '09:00',
              `${String(estimatedEndHour).padStart(2, '0')}:00`
            );

            return (
              <motion.article
                key={venue.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: idx * 0.04 }}
                whileHover={{ y: -3 }}
                className="group bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col shadow-xs hover:shadow-md hover:border-slate-300 transition-shadow"
              >
                <div className="aspect-[4/3] bg-slate-100 relative overflow-hidden">
                  {venue.imageUrl && !brokenImages[venue.id] ? (
                    <img
                      src={venue.imageUrl}
                      alt={venue.name}
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenImages((prev) => ({ ...prev, [venue.id]: true }))}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-500 p-4">
                      <Building2 className="w-8 h-8 mb-2" />
                      <span className="text-xs font-medium text-center">{venue.name}</span>
                    </div>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-slate-900 leading-snug font-display">
                      {venue.name}
                    </h3>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 truncate">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{venue.location}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-slate-600">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        {venue.capacity} cap
                      </span>
                    </div>
                    <div className="text-xs font-mono font-medium text-slate-800">
                      {formatCurrency(venue.hourlyRate)}/hr · {formatCurrency(venue.dayRate)}/day
                    </div>
                    {venue.amenities.length > 0 && (
                      <p className="text-xs text-slate-500 truncate">{venue.amenities.join(' · ')}</p>
                    )}

                    <div className="pt-1 text-xs">
                      {bookedOnDate.length === 0 ? (
                        <span className="text-emerald-700 font-medium">
                          Open all day on {formatDisplayDate(selectedDate)}
                        </span>
                      ) : (
                        <span className="text-amber-700 font-medium">
                          Reserved on {formatDisplayDate(selectedDate)}:{' '}
                          <span className="font-mono">
                            {bookedOnDate.map((s) => `${s.startTime}–${s.endTime}`).join(', ')}
                          </span>
                        </span>
                      )}
                    </div>

                    {/* Interactive Instant Quote Estimator */}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (isEstimating) {
                            setEstimatorOpenId(null);
                          } else {
                            setEstimatorOpenId(venue.id);
                            setEstimatorHours(4);
                          }
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 transition-colors"
                      >
                        <Calculator className="w-3.5 h-3.5" />
                        {isEstimating ? 'Hide Quick Quote' : 'Quick Cost Estimator'}
                      </button>

                      <AnimatePresence>
                        {isEstimating && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.16 }}
                            className="overflow-hidden"
                          >
                            <div className="mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs">
                              <div className="flex items-center gap-1.5">
                                {[4, 6, 9].map((hrs) => (
                                  <button
                                    key={hrs}
                                    type="button"
                                    onClick={() => setEstimatorHours(hrs)}
                                    className={`flex-1 py-1 rounded text-[11px] font-medium transition-colors ${
                                      estimatorHours === hrs
                                        ? 'bg-slate-900 text-white'
                                        : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    {hrs >= 8 ? 'Full Day' : `${hrs} hrs`}
                                  </button>
                                ))}
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-slate-500">Est. Venue Fee</span>
                                <span className="font-mono font-semibold text-slate-900">
                                  {formatCurrency(estQuote)}
                                </span>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <VenueStatusLabel status={venue.status} />
                    <button
                      type="button"
                      disabled={venue.status === 'maintenance'}
                      onClick={() => {
                        if (!currentAccount) {
                          onRequireAuth(
                            `Sign in or create a client account to book ${venue.name}.`,
                            () => onBookVenue(venue.id)
                          );
                          return;
                        }
                        onBookVenue(venue.id);
                      }}
                      aria-label={`Request booking for ${venue.name}`}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                    >
                      Book Space
                    </button>
                  </div>
                </div>
              </motion.article>
            );
          })}
        </section>
      </div>
    );
  }

  if (section === 'my_bookings') {
    if (!currentAccount) {
      return renderLockedGate(
        'Your Bookings',
        'A registered client account is required to reserve venues, avoid scheduling conflicts, and download your booking history.'
      );
    }

    return (
      <div className="space-y-6">
        {renderWelcomeBanner()}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              My Venue Bookings ({filteredBookings.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              All reservations automatically sync with A&amp;A events operations
            </p>
          </div>
          <button
            type="button"
            onClick={() => onBookVenue()}
            className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            New Venue Booking
          </button>
        </div>

        <PeriodFilterBar
          period={bookingPeriod}
          anchorDate={bookingAnchor}
          onPeriodChange={setBookingPeriod}
          onAnchorDateChange={setBookingAnchor}
          onDownloadPdf={() =>
            downloadBookingsRecordPdf({
              bookings: filteredBookings,
              venues,
              clients,
              periodLabel: `${currentAccount.company || currentAccount.name} · ${getPeriodLabel(
                bookingPeriod,
                bookingAnchor
              )}`,
            })
          }
          downloadLabel="Bookings PDF"
        />

        {filteredBookings.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Calendar className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">No venue bookings found for this period.</p>
            <button
              type="button"
              onClick={() => onBookVenue()}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Book a Venue
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Date &amp; Time</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Event &amp; Venue</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Quoted Total</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Billing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredBookings.map((booking) => {
                  const venue = venueMap.get(booking.venueId);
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
                          {venue?.name || 'Venue'} · {booking.guestCount} guests
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <BookingStatusLabel status={booking.status} />
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(booking.quotedTotal)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {linkedInvoice ? (
                          <div className="inline-flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => onPreviewInvoice(linkedInvoice)}
                              className="text-xs font-medium text-blue-700 hover:text-blue-900"
                            >
                              {linkedInvoice.invoiceNumber}
                            </button>
                            {linkedInvoice.balanceDue > 0 && linkedInvoice.status !== 'paid' && (
                              <button
                                type="button"
                                onClick={() => onPayInvoice(linkedInvoice)}
                                className="px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 transition-colors"
                              >
                                Pay Now
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Invoice pending</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        </section>
      </div>
    );
  }

  if (section === 'gmail') {
    if (!currentAccount) {
      return renderLockedGate(
        'Gmail Inbox & Support',
        `Sign in with your client account to connect Gmail and email A&A events (${CUSTOMER_SERVICE_EMAIL}) directly from the portal.`
      );
    }
    return (
      <div className="space-y-6">
        {renderWelcomeBanner()}
        {gmailSlot}
      </div>
    );
  }

  // my_billing section
  if (!currentAccount) {
    return renderLockedGate(
      'Invoices & Receipts',
      'Sign in with your client account to view invoices, settle balances, and download official PDF receipts.'
    );
  }

  return (
    <div className="space-y-6">
      {renderWelcomeBanner()}
      {/* Client Invoices */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              My Invoices ({filteredInvoices.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Settle open invoice balances to automatically confirm pending bookings
            </p>
          </div>
        </div>

        <PeriodFilterBar
          period={invoicePeriod}
          anchorDate={invoiceAnchor}
          onPeriodChange={setInvoicePeriod}
          onAnchorDateChange={setInvoiceAnchor}
          onDownloadPdf={() =>
            downloadInvoicesRecordPdf({
              invoices: filteredInvoices,
              clients,
              periodLabel: `${currentAccount.company || currentAccount.name} · ${getPeriodLabel(
                invoicePeriod,
                invoiceAnchor
              )}`,
            })
          }
          downloadLabel="Invoices Record PDF"
        />

        {filteredInvoices.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <FileText className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">No invoices found for the selected period.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Invoice #</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Event &amp; Dates</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Total</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Balance Due</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredInvoices.map((inv) => {
                  const bk = bookingMap.get(inv.bookingId);
                  const venue = bk ? venueMap.get(bk.venueId) : undefined;
                  const canPay = inv.status !== 'void' && inv.status !== 'paid' && inv.balanceDue > 0;
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">
                          {bk?.eventTitle || 'Venue Service'}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          Issued {formatDisplayDate(inv.issueDate)} · Due {formatDisplayDate(inv.dueDate)}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <InvoiceStatusLabel status={inv.status} />
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-900 whitespace-nowrap">
                        {formatCurrency(inv.totalAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(inv.balanceDue)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => onPreviewInvoice(inv)}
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
                                client: myClient,
                                booking: bk,
                                venue,
                                payments,
                              })
                            }
                            aria-label={`Download PDF for ${inv.invoiceNumber}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Invoice PDF
                          </button>
                          {canPay && (
                            <button
                              type="button"
                              onClick={() => onPayInvoice(inv)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 transition-colors"
                            >
                              <CreditCard className="w-3 h-3" />
                              Pay Invoice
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

      {/* Client Payment Receipts */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            My Payment Receipts ({filteredPayments.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Download official PDF receipts for your accounting records
          </p>
        </div>

        <PeriodFilterBar
          period={paymentPeriod}
          anchorDate={paymentAnchor}
          onPeriodChange={setPaymentPeriod}
          onAnchorDateChange={setPaymentAnchor}
          onDownloadPdf={() =>
            downloadPaymentsRecordPdf({
              payments: filteredPayments,
              invoices,
              clients,
              periodLabel: `${currentAccount.company || currentAccount.name} · ${getPeriodLabel(
                paymentPeriod,
                paymentAnchor
              )}`,
            })
          }
          downloadLabel="Payments Record PDF"
        />

        {filteredPayments.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Receipt className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">No payments recorded for the selected period.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Date &amp; Time</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Invoice #</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Channel &amp; Ref</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Amount</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredPayments.map((pay) => {
                  const inv = invoiceMap.get(pay.invoiceId);
                  const bk = inv ? bookingMap.get(inv.bookingId) : undefined;
                  const venue = bk ? venueMap.get(bk.venueId) : undefined;
                  return (
                    <tr key={pay.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-xs font-medium text-slate-900">
                          {formatDisplayDate(pay.paymentDate)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {formatDisplayTime(pay.paymentTime)}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {inv?.invoiceNumber || pay.invoiceId}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {formatPaymentMethod(pay.method)}
                        {pay.reference ? ` · ${pay.reference}` : ''}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-emerald-700 whitespace-nowrap">
                        +{formatCurrency(pay.amount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            downloadPaymentReceiptPdf({
                              payment: pay,
                              invoice: inv,
                              client: myClient,
                              booking: bk,
                              venue,
                            })
                          }
                          aria-label={`Download PDF receipt for ${pay.reference || pay.id}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Receipt PDF
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
