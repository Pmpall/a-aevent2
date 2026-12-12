import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import type { Booking, BookingStatus, Client, Venue } from '../../types';
import {
  calculateBookingQuote,
  findAvailableTimeSlots,
  formatCurrency,
  getBookedSlotsForVenueDate,
  hasBookingConflict,
  timeToMinutes,
} from '../../utils/billing';

interface BookingModalProps {
  open: boolean;
  booking: Booking | null;
  preselectedVenueId?: string;
  lockedClientId?: string;
  hideExistingEventTitles?: boolean;
  venues: Venue[];
  clients: Client[];
  existingBookings: Booking[];
  onClose: () => void;
  onSave: (
    payload: Omit<Booking, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string },
    createDraftInvoice: boolean
  ) => Promise<void>;
}

export function BookingModal({
  open,
  booking,
  preselectedVenueId,
  lockedClientId,
  hideExistingEventTitles = false,
  venues,
  clients,
  existingBookings,
  onClose,
  onSave,
}: BookingModalProps) {
  const [venueId, setVenueId] = useState('');
  const [clientId, setClientId] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [eventType, setEventType] = useState('Corporate Gala');
  const [eventDate, setEventDate] = useState('2026-12-22');
  const [startTime, setStartTime] = useState('17:00');
  const [endTime, setEndTime] = useState('22:00');
  const [guestCount, setGuestCount] = useState(100);
  const [status, setStatus] = useState<BookingStatus>('confirmed');
  const [quotedTotal, setQuotedTotal] = useState(0);
  const [quoteManuallyEdited, setQuoteManuallyEdited] = useState(false);
  const [notes, setNotes] = useState('');
  const [createDraftInvoice, setCreateDraftInvoice] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (booking) {
      setVenueId(booking.venueId);
      setClientId(lockedClientId || booking.clientId);
      setEventTitle(booking.eventTitle);
      setEventType(booking.eventType);
      setEventDate(booking.eventDate);
      setStartTime(booking.startTime);
      setEndTime(booking.endTime);
      setGuestCount(booking.guestCount);
      setStatus(booking.status);
      setQuotedTotal(booking.quotedTotal);
      setQuoteManuallyEdited(true);
      setNotes(booking.notes);
      setCreateDraftInvoice(false);
    } else {
      const defaultVenue =
        venues.find((v) => v.id === preselectedVenueId) ||
        venues.find((v) => v.status === 'available') ||
        venues[0];
      const defaultClient =
        (lockedClientId && clients.find((c) => c.id === lockedClientId)) || clients[0];
      const vId = defaultVenue?.id ?? '';
      setVenueId(vId);
      setClientId(lockedClientId || defaultClient?.id || '');
      setEventTitle('');
      setEventType('Corporate Gala');
      setEventDate('2026-12-22');
      setStartTime('17:00');
      setEndTime('22:00');
      setGuestCount(Math.min(100, defaultVenue?.capacity ?? 100));
      setStatus(lockedClientId ? 'pending' : 'confirmed');
      setQuotedTotal(calculateBookingQuote(defaultVenue, '17:00', '22:00'));
      setQuoteManuallyEdited(false);
      setNotes('');
      setCreateDraftInvoice(true);
    }
    setError(null);
  }, [open, booking, preselectedVenueId, lockedClientId, venues, clients]);

  const selectedVenue = venues.find((v) => v.id === venueId);

  useEffect(() => {
    if (!open || quoteManuallyEdited) return;
    setQuotedTotal(calculateBookingQuote(selectedVenue, startTime, endTime));
  }, [open, selectedVenue, startTime, endTime, quoteManuallyEdited]);

  if (!open) return null;

  const conflictCheck = hasBookingConflict(
    {
      id: booking?.id ?? 'new_booking_check',
      venueId,
      eventDate,
      startTime,
      endTime,
      status,
    },
    existingBookings
  );

  const venueMaintenanceBlocked = !booking && selectedVenue?.status === 'maintenance';
  const sameDayBookedSlots = getBookedSlotsForVenueDate(
    venueId,
    eventDate,
    existingBookings,
    booking?.id
  );
  const requestedMinutes = (() => {
    const s = timeToMinutes(startTime);
    const e = timeToMinutes(endTime);
    return s >= 0 && e > s ? e - s : 240;
  })();
  const alternativeSlots = conflictCheck.conflict
    ? findAvailableTimeSlots(
        venueId,
        eventDate,
        requestedMinutes,
        existingBookings,
        booking?.id
      )
    : [];

  const capacityExceeded = selectedVenue && guestCount > selectedVenue.capacity;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!venueId) {
      setError('Please select a venue.');
      return;
    }
    if (venueMaintenanceBlocked) {
      setError(`${selectedVenue?.name} is currently in maintenance and cannot accept new bookings.`);
      return;
    }
    if (!clientId) {
      setError('Please select a client.');
      return;
    }
    if (!eventTitle.trim()) {
      setError('Event title is required.');
      return;
    }
    if (conflictCheck.conflict) {
      setError(conflictCheck.reason || 'Schedule conflict detected.');
      return;
    }

    setSaving(true);
    try {
      await onSave(
        {
          id: booking?.id,
          venueId,
          clientId,
          eventTitle: eventTitle.trim(),
          eventType: eventType.trim() || 'Private Event',
          eventDate,
          startTime,
          endTime,
          guestCount: Math.max(1, Number(guestCount) || 1),
          status,
          quotedTotal: Math.max(0, Number(quotedTotal) || 0),
          notes: notes.trim(),
        },
        !booking && createDraftInvoice
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save booking.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="booking-modal-title" className="text-base font-semibold text-slate-900">
              {booking ? 'Edit Venue Booking' : 'New Venue Booking'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Automatic double-booking check and instant venue pricing
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!error && (conflictCheck.conflict || venueMaintenanceBlocked) && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg space-y-2 text-xs text-red-900">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                <div>
                  <p className="font-semibold">
                    {venueMaintenanceBlocked
                      ? 'Venue Unavailable (Maintenance)'
                      : 'Double Booking Detected'}
                  </p>
                  <p className="mt-0.5">
                    {venueMaintenanceBlocked
                      ? `${selectedVenue?.name} is marked under maintenance. Choose another venue.`
                      : hideExistingEventTitles && conflictCheck.conflictingBooking
                        ? `Selected time overlaps an existing reservation (${conflictCheck.conflictingBooking.startTime}–${conflictCheck.conflictingBooking.endTime}) on ${eventDate}.`
                        : conflictCheck.reason}
                  </p>
                </div>
              </div>
              {!venueMaintenanceBlocked && alternativeSlots.length > 0 && (
                <div className="pl-6 flex flex-wrap items-center gap-2">
                  <span className="text-red-800 font-medium">Available open slots on {eventDate}:</span>
                  {alternativeSlots.slice(0, 3).map((slot) => (
                    <button
                      key={`${slot.startTime}-${slot.endTime}`}
                      type="button"
                      onClick={() => {
                        setStartTime(slot.startTime);
                        setEndTime(slot.endTime);
                        setError(null);
                      }}
                      className="px-2 py-1 font-mono text-xs font-medium bg-white text-slate-900 border border-red-200 rounded hover:bg-slate-50 transition-colors"
                    >
                      Use {slot.startTime}–{slot.endTime}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!conflictCheck.conflict && !venueMaintenanceBlocked && venueId && eventDate && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 space-y-1">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                <span>
                  Slot available for {selectedVenue?.name} on {eventDate} ({startTime}–{endTime})
                </span>
              </div>
              {sameDayBookedSlots.length > 0 && (
                <p className="pl-6 text-emerald-800">
                  Existing reservations on this date:{' '}
                  {sameDayBookedSlots
                    .map((b) =>
                      hideExistingEventTitles
                        ? `${b.startTime}–${b.endTime} (Reserved)`
                        : `${b.startTime}–${b.endTime} (${b.eventTitle})`
                    )
                    .join(' · ')}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="bk-title" className="block text-xs font-medium text-slate-700 mb-1">
                Event Title
              </label>
              <input
                id="bk-title"
                type="text"
                required
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="e.g. Summit Keynote & Dinner"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="bk-type" className="block text-xs font-medium text-slate-700 mb-1">
                Event Category
              </label>
              <select
                id="bk-type"
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                <option value="Corporate Gala">Corporate Gala</option>
                <option value="Executive Dinner">Executive Dinner</option>
                <option value="Product Launch">Product Launch</option>
                <option value="Gallery Showcase">Gallery Showcase</option>
                <option value="Conference">Conference</option>
                <option value="Fundraiser">Fundraiser</option>
                <option value="Private Celebration">Private Celebration</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="bk-venue" className="block text-xs font-medium text-slate-700 mb-1">
                Venue Space
              </label>
              <select
                id="bk-venue"
                required
                value={venueId}
                onChange={(e) => setVenueId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} (Cap. {v.capacity} · {formatCurrency(v.hourlyRate)}/hr)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="bk-client" className="block text-xs font-medium text-slate-700 mb-1">
                Client Account
              </label>
              {lockedClientId ? (
                <div className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-800">
                  {(() => {
                    const c = clients.find((item) => item.id === lockedClientId);
                    return c ? (c.company ? `${c.company} (${c.name})` : c.name) : 'Your Client Account';
                  })()}
                </div>
              ) : (
                <select
                  id="bk-client"
                  required
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.company ? `${c.company} (${c.name})` : c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="bk-date" className="block text-xs font-medium text-slate-700 mb-1">
                Event Date
              </label>
              <input
                id="bk-date"
                type="date"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="bk-start" className="block text-xs font-medium text-slate-700 mb-1">
                Start Time
              </label>
              <input
                id="bk-start"
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="bk-end" className="block text-xs font-medium text-slate-700 mb-1">
                End Time
              </label>
              <input
                id="bk-end"
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="bk-guests" className="block text-xs font-medium text-slate-700 mb-1">
                Guest Count
              </label>
              <input
                id="bk-guests"
                type="number"
                min={1}
                max={100000}
                required
                value={guestCount}
                onChange={(e) => setGuestCount(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              {capacityExceeded && (
                <p className="text-xs text-amber-700 mt-1">
                  Exceeds {selectedVenue?.name} capacity ({selectedVenue?.capacity})
                </p>
              )}
            </div>

            <div>
              <label htmlFor="bk-status" className="block text-xs font-medium text-slate-700 mb-1">
                Booking Status
              </label>
              {lockedClientId ? (
                <div className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-700">
                  Pending (auto-confirms upon deposit payment)
                </div>
              ) : (
                <select
                  id="bk-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as BookingStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                >
                  <option value="pending">Pending</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              )}
            </div>

            <div>
              <label htmlFor="bk-quote" className="block text-xs font-medium text-slate-700 mb-1">
                Quoted Total (Ksh)
              </label>
              <input
                id="bk-quote"
                type="number"
                min={0}
                step="0.01"
                required
                readOnly={Boolean(lockedClientId)}
                value={quotedTotal}
                onChange={(e) => {
                  setQuoteManuallyEdited(true);
                  setQuotedTotal(Number(e.target.value));
                }}
                className={`w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 ${
                  lockedClientId ? 'bg-slate-50 text-slate-700' : ''
                }`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="bk-notes" className="block text-xs font-medium text-slate-700 mb-1">
              Production & Staging Notes
            </label>
            <textarea
              id="bk-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catering load-in times, AV requirements, seating layout..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {!booking && !lockedClientId && (
            <label className="flex items-center gap-2.5 text-sm text-slate-700 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={createDraftInvoice}
                onChange={(e) => setCreateDraftInvoice(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-blue-600"
              />
              <span>Automatically generate a linked draft invoice for this booking</span>
            </label>
          )}

          {!booking && lockedClientId && (
            <p className="text-xs text-slate-500">
              Submitting this booking automatically generates an invoice with 16% VAT and syncs directly with A&amp;A events administration.
            </p>
          )}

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
              disabled={saving || conflictCheck.conflict || venueMaintenanceBlocked}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {saving ? 'Saving...' : booking ? 'Save Changes' : 'Confirm Booking'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
