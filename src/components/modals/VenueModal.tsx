import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Venue, VenueStatus } from '../../types';

interface VenueModalProps {
  open: boolean;
  venue: Venue | null;
  onClose: () => void;
  onSave: (payload: Omit<Venue, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }) => Promise<void>;
}

export function VenueModal({ open, venue, onClose, onSave }: VenueModalProps) {
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState(120);
  const [hourlyRate, setHourlyRate] = useState(15000);
  const [dayRate, setDayRate] = useState(110000);
  const [amenitiesText, setAmenitiesText] = useState('');
  const [status, setStatus] = useState<VenueStatus>('available');
  const [imageUrl, setImageUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (venue) {
      setName(venue.name);
      setLocation(venue.location);
      setCapacity(venue.capacity);
      setHourlyRate(venue.hourlyRate);
      setDayRate(venue.dayRate);
      setAmenitiesText(venue.amenities.join(', '));
      setStatus(venue.status);
      setImageUrl(venue.imageUrl);
    } else {
      setName('');
      setLocation('');
      setCapacity(120);
      setHourlyRate(15000);
      setDayRate(110000);
      setAmenitiesText('AV Rig, Catering Prep, Step-Free Access');
      setStatus('available');
      setImageUrl('/src/assets/images/venue_grand_conservatory_1797016984628.jpg');
    }
    setError(null);
  }, [open, venue]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !location.trim()) {
      setError('Venue name and location are required.');
      return;
    }
    setSaving(true);
    try {
      const amenities = amenitiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);
      await onSave({
        id: venue?.id,
        name: name.trim(),
        location: location.trim(),
        capacity: Math.max(1, Number(capacity) || 1),
        hourlyRate: Math.max(0, Number(hourlyRate) || 0),
        dayRate: Math.max(0, Number(dayRate) || 0),
        amenities,
        status,
        imageUrl: imageUrl.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save venue.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="venue-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 id="venue-modal-title" className="text-base font-semibold text-slate-900">
            {venue ? 'Edit Venue' : 'Add Venue'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close venue dialog"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="ven-name" className="block text-xs font-medium text-slate-700 mb-1">
              Venue Name
            </label>
            <input
              id="ven-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label htmlFor="ven-loc" className="block text-xs font-medium text-slate-700 mb-1">
              Location (Kenya)
            </label>
            <input
              id="ven-loc"
              type="text"
              required
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Karen, Nairobi · Langata Road"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="ven-cap" className="block text-xs font-medium text-slate-700 mb-1">
                Capacity
              </label>
              <input
                id="ven-cap"
                type="number"
                min={1}
                required
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="ven-hr" className="block text-xs font-medium text-slate-700 mb-1">
                Hourly Rate (Ksh)
              </label>
              <input
                id="ven-hr"
                type="number"
                min={0}
                required
                value={hourlyRate}
                onChange={(e) => setHourlyRate(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="ven-day" className="block text-xs font-medium text-slate-700 mb-1">
                Full Day (Ksh)
              </label>
              <input
                id="ven-day"
                type="number"
                min={0}
                required
                value={dayRate}
                onChange={(e) => setDayRate(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="ven-status" className="block text-xs font-medium text-slate-700 mb-1">
                Operational Status
              </label>
              <select
                id="ven-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as VenueStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="available">Available</option>
                <option value="maintenance">Maintenance</option>
              </select>
            </div>
            <div>
              <label htmlFor="ven-amenities" className="block text-xs font-medium text-slate-700 mb-1">
                Amenities (comma-separated)
              </label>
              <input
                id="ven-amenities"
                type="text"
                value={amenitiesText}
                onChange={(e) => setAmenitiesText(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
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
              {saving ? 'Saving...' : venue ? 'Save Venue' : 'Add Venue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
