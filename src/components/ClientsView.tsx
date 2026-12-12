import { useState } from 'react';
import { FileText, Search, Trash2, Users } from 'lucide-react';
import type { Booking, Client, Invoice } from '../types';
import { formatCurrency } from '../utils/billing';

interface ClientsViewProps {
  clients: Client[];
  bookings: Booking[];
  invoices: Invoice[];
  onNewClient: () => void;
  onEditClient: (client: Client) => void;
  onDeleteClient: (clientId: string) => void;
  onNewInvoiceForClient: (clientId: string) => void;
}

export function ClientsView({
  clients,
  bookings,
  invoices,
  onNewClient,
  onEditClient,
  onDeleteClient,
  onNewInvoiceForClient,
}: ClientsViewProps) {
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = clients.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.company.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q)
    );
  });

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Client Directory</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {clients.length} client account{clients.length === 1 ? '' : 's'} with billing contacts and balances
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search clients"
              placeholder="Search name, company, email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-10 text-center space-y-3">
          <Users className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm text-slate-600">No clients match your search.</p>
          <button
            type="button"
            onClick={onNewClient}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            Add Client
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">Client & Organization</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Contact Details</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Bookings</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Total Billed</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Open Balance</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.map((client) => {
                const clientBookings = bookings.filter(
                  (b) => b.clientId === client.id && b.status !== 'cancelled'
                );
                const clientInvoices = invoices.filter(
                  (i) => i.clientId === client.id && i.status !== 'void'
                );
                const totalBilled = clientInvoices.reduce((s, i) => s + i.totalAmount, 0);
                const openBalance = clientInvoices.reduce((s, i) => s + i.balanceDue, 0);
                const hasLinkedRecords = clientBookings.length > 0 || clientInvoices.length > 0;

                return (
                  <tr key={client.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">
                        {client.company || client.name}
                      </div>
                      <div className="text-xs text-slate-500">
                        {client.company ? client.name : 'Private Client'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-xs text-slate-700">{client.email}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {client.phone || 'No phone on file'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-700">
                      {clientBookings.length}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {formatCurrency(totalBilled)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono text-xs font-semibold whitespace-nowrap ${
                        openBalance > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatCurrency(openBalance)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onNewInvoiceForClient(client.id)}
                          aria-label={`Create invoice for ${client.company || client.name}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Bill
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditClient(client)}
                          aria-label={`Edit client ${client.company || client.name}`}
                          className="text-xs font-medium text-slate-700 hover:text-slate-900"
                        >
                          Edit
                        </button>
                        {!hasLinkedRecords && (
                          confirmDeleteId === client.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteClient(client.id);
                                setConfirmDeleteId(null);
                              }}
                              className="text-xs font-semibold text-red-700 hover:text-red-900"
                            >
                              Confirm Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(client.id)}
                              aria-label={`Delete client ${client.company || client.name}`}
                              className="text-slate-400 hover:text-red-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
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
