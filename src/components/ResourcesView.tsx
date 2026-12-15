import { useState } from 'react';
import { Briefcase, Package, Plus, Search, Trash2, UserCheck, Wrench } from 'lucide-react';
import type { Booking, EventResource, ResourceCategory } from '../types';
import { formatCurrency } from '../utils/billing';
import { getAllocatedResourceQuantity } from '../utils/resources';

interface ResourcesViewProps {
  resources: EventResource[];
  bookings: Booking[];
  canManage: boolean;
  onNewResource: (defaultCategory?: ResourceCategory) => void;
  onEditResource: (resource: EventResource) => void;
  onDeleteResource: (resourceId: string) => void;
}

const CATEGORY_TABS: { id: 'all' | ResourceCategory; label: string }[] = [
  { id: 'all', label: 'All Resources' },
  { id: 'vendor', label: 'Vendors' },
  { id: 'staff', label: 'Event Staff' },
  { id: 'equipment', label: 'Equipment' },
];

function getCategoryLabel(category: ResourceCategory): string {
  switch (category) {
    case 'vendor':
      return 'Vendor';
    case 'staff':
      return 'Staff';
    case 'equipment':
      return 'Equipment';
    default:
      return 'Resource';
  }
}

export function ResourcesView({
  resources,
  bookings,
  canManage,
  onNewResource,
  onEditResource,
  onDeleteResource,
}: ResourcesViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | ResourceCategory>('all');
  const [search, setSearch] = useState('');
  const [scheduleDate, setScheduleDate] = useState('2026-12-18');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const vendorCount = resources.filter((r) => r.category === 'vendor').length;
  const staffCount = resources.filter((r) => r.category === 'staff').length;
  const equipmentUnits = resources
    .filter((r) => r.category === 'equipment')
    .reduce((sum, r) => sum + r.totalQuantity, 0);

  const filtered = resources.filter((res) => {
    if (categoryFilter !== 'all' && res.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        res.name.toLowerCase().includes(q) ||
        res.specialty.toLowerCase().includes(q) ||
        res.notes.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* 4-column hairline summary strip */}
      <section
        aria-label="Resource inventory summary"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
      >
        <div className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Managed Resources</span>
            <Package className="w-4 h-4 text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {resources.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Vendors, staff &amp; equipment lines</p>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Partner Vendors</span>
            <Briefcase className="w-4 h-4 text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {vendorCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Catering, florals &amp; production</p>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Event Staff Roles</span>
            <UserCheck className="w-4 h-4 text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {staffCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Coordinators, AV &amp; valet teams</p>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Equipment Units</span>
            <Wrench className="w-4 h-4 text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {equipmentUnits}
          </p>
          <p className="mt-1 text-xs text-slate-500">Tracked stock across active gear</p>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
            role="tablist"
            aria-label="Resource category filter"
          >
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={categoryFilter === tab.id}
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="res-check-date" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                Allocation Date:
              </label>
              <input
                id="res-check-date"
                type="date"
                value={scheduleDate}
                onChange={(e) => setScheduleDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-white"
              />
            </div>

            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search resources"
                placeholder="Search vendor, staff, or gear..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            {canManage && (
              <button
                type="button"
                onClick={() =>
                  onNewResource(categoryFilter === 'all' ? 'vendor' : categoryFilter)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Resource
              </button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Package className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">No vendors, staff, or equipment match this filter.</p>
            {canManage && (
              <button
                type="button"
                onClick={() => onNewResource(categoryFilter === 'all' ? 'vendor' : categoryFilter)}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Add Resource
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Resource &amp; Specialty</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Category</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Contact</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Stock &amp; Date Availability</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Event Rate</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((res) => {
                  const assignedOnDate = getAllocatedResourceQuantity(
                    res.id,
                    { eventDate: scheduleDate, startTime: '00:00', endTime: '23:59' },
                    bookings
                  );
                  const remainingOnDate =
                    res.status === 'available'
                      ? Math.max(0, res.totalQuantity - assignedOnDate)
                      : 0;

                  return (
                    <tr key={res.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{res.name}</div>
                        <div className="text-xs text-slate-500">{res.specialty}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-md ${
                            res.category === 'vendor'
                              ? 'bg-blue-50 text-blue-800'
                              : res.category === 'staff'
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          {getCategoryLabel(res.category)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div>{res.contactPhone || 'Internal'}</div>
                        {res.contactEmail && (
                          <div className="text-slate-400 truncate max-w-[190px]">
                            {res.contactEmail}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs">
                        {res.status !== 'available' ? (
                          <span className="font-medium text-amber-700 capitalize">{res.status}</span>
                        ) : (
                          <div>
                            <span
                              className={`font-mono font-semibold ${
                                remainingOnDate > 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {remainingOnDate} / {res.totalQuantity} open
                            </span>
                            <span className="text-slate-400 ml-1.5">
                              ({assignedOnDate} booked on {scheduleDate})
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(res.unitRate)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canManage ? (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => onEditResource(res)}
                              aria-label={`Edit ${res.name}`}
                              className="text-xs font-medium text-slate-700 hover:text-slate-900"
                            >
                              Edit
                            </button>
                            {confirmDeleteId === res.id ? (
                              <span className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteResource(res.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="text-xs font-semibold text-red-700 hover:text-red-900"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-xs text-slate-500 hover:text-slate-700"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(res.id)}
                                aria-label={`Delete ${res.name}`}
                                className="text-slate-400 hover:text-red-700"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">View only</span>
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
