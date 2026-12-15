import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { EventResource, ResourceCategory, ResourceStatus } from '../../types';

interface ResourceModalProps {
  open: boolean;
  resource: EventResource | null;
  defaultCategory?: ResourceCategory;
  onClose: () => void;
  onSave: (payload: Omit<EventResource, 'id'> & { id?: string }) => Promise<void>;
}

export function ResourceModal({
  open,
  resource,
  defaultCategory = 'vendor',
  onClose,
  onSave,
}: ResourceModalProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ResourceCategory>('vendor');
  const [specialty, setSpecialty] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [totalQuantity, setTotalQuantity] = useState(1);
  const [unitRate, setUnitRate] = useState(15000);
  const [status, setStatus] = useState<ResourceStatus>('available');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (resource) {
      setName(resource.name);
      setCategory(resource.category);
      setSpecialty(resource.specialty);
      setContactEmail(resource.contactEmail || '');
      setContactPhone(resource.contactPhone || '');
      setTotalQuantity(resource.totalQuantity);
      setUnitRate(resource.unitRate);
      setStatus(resource.status);
      setNotes(resource.notes);
    } else {
      setName('');
      setCategory(defaultCategory);
      setSpecialty('');
      setContactEmail('');
      setContactPhone('');
      setTotalQuantity(1);
      setUnitRate(15000);
      setStatus('available');
      setNotes('');
    }
    setError(null);
  }, [open, resource, defaultCategory]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Resource name is required.');
      return;
    }
    if (!specialty.trim()) {
      setError('Role, service specialty, or equipment specification is required.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        id: resource?.id,
        name: name.trim(),
        category,
        specialty: specialty.trim(),
        contactEmail: contactEmail.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
        totalQuantity: Math.max(1, Math.round(Number(totalQuantity) || 1)),
        unitRate: Math.max(0, Number(unitRate) || 0),
        status,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save resource.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resource-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="resource-modal-title" className="text-base font-semibold text-slate-900">
              {resource ? `Edit ${resource.name}` : 'Add Vendor, Staff, or Equipment'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Assign stock, rates, and availability for event allocation
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close resource dialog"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="res-category" className="block text-xs font-medium text-slate-700 mb-1">
                Category
              </label>
              <select
                id="res-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ResourceCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="vendor">Partner Vendor</option>
                <option value="staff">Event Staff</option>
                <option value="equipment">Equipment &amp; Assets</option>
              </select>
            </div>
            <div>
              <label htmlFor="res-status" className="block text-xs font-medium text-slate-700 mb-1">
                Status
              </label>
              <select
                id="res-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ResourceStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="available">Available</option>
                <option value="maintenance">Maintenance</option>
                <option value="unavailable">Unavailable</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="res-name" className="block text-xs font-medium text-slate-700 mb-1">
              Name *
            </label>
            <input
              id="res-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                category === 'vendor'
                  ? 'e.g. Mombasa Coastal Catering'
                  : category === 'staff'
                  ? 'e.g. Amina Yusuf — Coordinator'
                  : 'e.g. LED Stage Backdrop Kit'
              }
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div>
            <label htmlFor="res-specialty" className="block text-xs font-medium text-slate-700 mb-1">
              Specialty / Service Scope *
            </label>
            <input
              id="res-specialty"
              type="text"
              required
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              placeholder="e.g. Banquet Catering, Sound Mixing, Outdoor Canopy"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="res-qty" className="block text-xs font-medium text-slate-700 mb-1">
                {category === 'equipment' ? 'Stock Units' : 'Concurrent Capacity'}
              </label>
              <input
                id="res-qty"
                type="number"
                min={1}
                max={1000}
                required
                value={totalQuantity}
                onChange={(e) => setTotalQuantity(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="res-rate" className="block text-xs font-medium text-slate-700 mb-1">
                Unit Rate per Event (Ksh)
              </label>
              <input
                id="res-rate"
                type="number"
                min={0}
                step="100"
                required
                value={unitRate}
                onChange={(e) => setUnitRate(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="res-phone" className="block text-xs font-medium text-slate-700 mb-1">
                Phone (Optional)
              </label>
              <input
                id="res-phone"
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+254 7..."
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="res-email" className="block text-xs font-medium text-slate-700 mb-1">
                Email (Optional)
              </label>
              <input
                id="res-email"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="contact@vendor.co.ke"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label htmlFor="res-notes" className="block text-xs font-medium text-slate-700 mb-1">
              Operational Notes
            </label>
            <textarea
              id="res-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Setup requirements, dispatch lead time, or vendor terms..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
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
              {saving ? 'Saving...' : resource ? 'Save Resource' : 'Add Resource'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
