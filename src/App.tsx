import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  FileText,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Package,
  Phone,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AdminAuthGate } from './components/AdminAuthGate';
import { BookingsView } from './components/BookingsView';
import {
  ClerkAwareSignOutButton,
  ClerkHeaderAuthControls,
  ClerkSessionBridge,
} from './components/ClerkAuthControls';
import { ClientPortalView } from './components/ClientPortalView';
import { ClientsView } from './components/ClientsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GmailWorkspaceView } from './components/GmailWorkspaceView';
import { InvoicesView } from './components/InvoicesView';
import { BookingModal } from './components/modals/BookingModal';
import { ClientAuthModal } from './components/modals/ClientAuthModal';
import { ClientModal } from './components/modals/ClientModal';
import { InvoiceModal } from './components/modals/InvoiceModal';
import { InvoicePreviewModal } from './components/modals/InvoicePreviewModal';
import { PaymentModal } from './components/modals/PaymentModal';
import { ResourceModal } from './components/modals/ResourceModal';
import { VenueModal } from './components/modals/VenueModal';
import { OverviewView } from './components/OverviewView';
import { PaymentsView } from './components/PaymentsView';
import { ResourcesView } from './components/ResourcesView';
import {
  ACCOUNTING_STAFF_EMAIL,
  ADMIN_PRIMARY_EMAIL,
  CUSTOMER_SERVICE_EMAIL,
  CUSTOMER_SERVICE_PHONE,
  EVENT_MANAGER_EMAIL,
} from './constants/support';
import { useEventBillingStore } from './hooks/useEventBillingStore';
import type {
  AppSection,
  Booking,
  Client,
  ClientAccount,
  ClientSection,
  EventResource,
  GmailComposePrefill,
  Invoice,
  Payment,
  PortalMode,
  ResourceCategory,
  Venue,
} from './types';
import { formatCurrency } from './utils/billing';
import { downloadPaymentReceiptPdf } from './utils/pdfExport';
import {
  canAccessAdminSection,
  canManageBillingAndPayments,
  canManageBookingsAndVenues,
  canManageResources,
  STAFF_ROLE_LABELS,
} from './utils/rbac';

const ADMIN_NAV_ITEMS: { id: AppSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'bookings', label: 'Venues & Bookings', icon: Calendar },
  { id: 'resources', label: 'Vendors & Resources', icon: Package },
  { id: 'clients', label: 'Clients', icon: Users },
  { id: 'invoices', label: 'Invoices', icon: FileText },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'gmail', label: 'Gmail', icon: Mail },
];

const CLIENT_NAV_ITEMS: { id: ClientSection; label: string; icon: typeof Building2 }[] = [
  { id: 'browse', label: 'Browse Venues', icon: Building2 },
  { id: 'my_bookings', label: 'My Bookings', icon: Calendar },
  { id: 'my_billing', label: 'My Invoices & Receipts', icon: Receipt },
  { id: 'gmail', label: 'Gmail', icon: Mail },
];

const ADMIN_SECTION_TITLES: Record<AppSection, string> = {
  overview: 'Admin Overview',
  bookings: 'Venues & Bookings',
  resources: 'Vendors, Staff & Equipment',
  clients: 'Clients',
  invoices: 'Invoices',
  payments: 'Payments',
  gmail: 'Gmail Communications',
};

const CLIENT_SECTION_TITLES: Record<ClientSection, string> = {
  browse: 'Kenya Venue Catalog',
  my_bookings: 'My Bookings',
  my_billing: 'My Invoices & Receipts',
  gmail: 'Gmail Inbox & Support',
};

function AtriumWorkspace({
  clerkEnabled,
  clerkKeyInvalid,
}: {
  clerkEnabled: boolean;
  clerkKeyInvalid: boolean;
}) {
  const store = useEventBillingStore();
  const [portal, setPortal] = useState<PortalMode>('client');
  const [adminSection, setAdminSection] = useState<AppSection>('overview');
  const [clientSection, setClientSection] = useState<ClientSection>('browse');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleClerkSynced = useCallback(
    (account: ClientAccount) => {
      store.applyClerkAccount(account);
    },
    [store]
  );

  const handleClerkSignedOut = useCallback(() => {
    store.applyClerkAccount(null);
  }, [store]);

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // Client auth gate modal & new account welcome state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [pendingAuthAction, setPendingAuthAction] = useState<(() => void) | null>(null);
  const [welcomeAccount, setWelcomeAccount] = useState<ClientAccount | null>(null);
  const hadOppositeSessionRef = useRef<'client' | 'admin' | null>(null);

  // Operational modals
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [preselectedVenueId, setPreselectedVenueId] = useState<string | undefined>(undefined);
  const [bookingClientPortalMode, setBookingClientPortalMode] = useState(false);

  const [venueModalOpen, setVenueModalOpen] = useState(false);
  const [editingVenue, setEditingVenue] = useState<Venue | null>(null);

  const [resourceModalOpen, setResourceModalOpen] = useState(false);
  const [editingResource, setEditingResource] = useState<EventResource | null>(null);
  const [resourceDefaultCategory, setResourceDefaultCategory] = useState<ResourceCategory>('vendor');

  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);

  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [invoicePreselectBooking, setInvoicePreselectBooking] = useState<Booking | null>(null);
  const [invoicePreselectClientId, setInvoicePreselectClientId] = useState<string | undefined>(undefined);

  const [previewInvoiceId, setPreviewInvoiceId] = useState<string | null>(null);

  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentPreselectInvoice, setPaymentPreselectInvoice] = useState<Invoice | null>(null);
  const [paymentClientScoped, setPaymentClientScoped] = useState(false);
  const [gmailComposePrefill, setGmailComposePrefill] = useState<GmailComposePrefill | null>(null);

  useEffect(() => {
    if (store.adminAuthorized && !canAccessAdminSection(store.adminRole, adminSection)) {
      setAdminSection('overview');
    }
  }, [store.adminAuthorized, store.adminRole, adminSection]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAuthModalOpen(false);
        setBookingModalOpen(false);
        setVenueModalOpen(false);
        setResourceModalOpen(false);
        setClientModalOpen(false);
        setInvoiceModalOpen(false);
        setPreviewInvoiceId(null);
        setPaymentModalOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const previewInvoice = previewInvoiceId
    ? store.invoices.find((i) => i.id === previewInvoiceId) ?? null
    : null;

  const openRequireAuth = (reason: string, onAfterAuth?: () => void) => {
    setAuthReason(reason);
    setPendingAuthAction(() => onAfterAuth ?? null);
    setAuthModalOpen(true);
  };

  const openClientBooking = (venueId?: string) => {
    if (!store.currentClientAccount) {
      openRequireAuth(
        'Sign in or create a free client account to reserve Kenyan venues and generate your invoice.',
        () => {
          setEditingBooking(null);
          setPreselectedVenueId(venueId);
          setBookingClientPortalMode(true);
          setBookingModalOpen(true);
        }
      );
      return;
    }
    setEditingBooking(null);
    setPreselectedVenueId(venueId);
    setBookingClientPortalMode(true);
    setBookingModalOpen(true);
  };

  const openAdminNewBooking = (venueId?: string) => {
    setEditingBooking(null);
    setPreselectedVenueId(venueId);
    setBookingClientPortalMode(false);
    setBookingModalOpen(true);
  };

  const openEditBooking = (booking: Booking) => {
    setEditingBooking(booking);
    setPreselectedVenueId(undefined);
    setBookingClientPortalMode(false);
    setBookingModalOpen(true);
  };

  const openNewInvoice = (opts?: { booking?: Booking; clientId?: string }) => {
    setEditingInvoice(null);
    setInvoicePreselectBooking(opts?.booking ?? null);
    setInvoicePreselectClientId(opts?.clientId);
    setInvoiceModalOpen(true);
  };

  const openEditInvoice = (invoice: Invoice) => {
    setEditingInvoice(invoice);
    setInvoicePreselectBooking(null);
    setInvoicePreselectClientId(undefined);
    setInvoiceModalOpen(true);
  };

  const openRecordPayment = (invoice?: Invoice, clientScoped = false) => {
    setPaymentPreselectInvoice(invoice ?? null);
    setPaymentClientScoped(clientScoped);
    setPaymentModalOpen(true);
  };

  const handleSaveBooking = async (
    payload: Omit<Booking, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string },
    createDraftInvoice: boolean
  ) => {
    await store.saveBooking(payload, {
      source: bookingClientPortalMode ? 'client' : 'admin',
      autoInvoice: bookingClientPortalMode ? true : createDraftInvoice,
    });
    showToast(
      bookingClientPortalMode
        ? `Reservation submitted for "${payload.eventTitle}" and synced with Admin.`
        : `Booking "${payload.eventTitle}" saved.`
    );
  };

  const handleClientNav = (target: ClientSection) => {
    if (target !== 'browse' && !store.currentClientAccount) {
      openRequireAuth(
        `Sign in or create an account to view ${CLIENT_SECTION_TITLES[target]}.`,
        () => setClientSection(target)
      );
      return;
    }
    setClientSection(target);
    setMobileMenuOpen(false);
  };

  const handleDownloadPaymentReceipt = (payment: Payment, invoice: Invoice) => {
    const client = store.clients.find((c) => c.id === payment.clientId);
    const booking = invoice.bookingId
      ? store.bookings.find((b) => b.id === invoice.bookingId)
      : undefined;
    const venue = booking ? store.venues.find((v) => v.id === booking.venueId) : undefined;
    downloadPaymentReceiptPdf({ payment, invoice, client, booking, venue });
    showToast(`Receipt PDF downloaded for ${invoice.invoiceNumber}.`);
  };

  const handleEmailInvoice = useCallback(
    (invoice: Invoice) => {
      const client = store.clients.find((c) => c.id === invoice.clientId);
      const booking = invoice.bookingId
        ? store.bookings.find((b) => b.id === invoice.bookingId)
        : undefined;
      const venue = booking ? store.venues.find((v) => v.id === booking.venueId) : undefined;

      setGmailComposePrefill({
        key: Date.now(),
        to: client?.email || '',
        subject: `Invoice ${invoice.invoiceNumber}${booking ? ` — ${booking.eventTitle}` : ''} | A&A events`,
        body: [
          `Hello ${client?.name || 'Valued Client'},`,
          '',
          `Please find the billing details for invoice ${invoice.invoiceNumber}:`,
          booking ? `• Event: ${booking.eventTitle} (${booking.eventDate})` : null,
          venue ? `• Venue: ${venue.name}` : null,
          `• Total Amount: ${formatCurrency(invoice.totalAmount)}`,
          `• Amount Paid: ${formatCurrency(invoice.amountPaid)}`,
          `• Balance Due: ${formatCurrency(invoice.balanceDue)}`,
          `• Due Date: ${invoice.dueDate}`,
          '',
          'You can view and settle this invoice directly from your A&A events Client Portal.',
          '',
          'Warm regards,',
          'A&A events',
          `Customer Service: ${CUSTOMER_SERVICE_PHONE} | ${CUSTOMER_SERVICE_EMAIL}`,
        ]
          .filter((line): line is string => line !== null)
          .join('\n'),
      });
      setPortal('admin');
      setAdminSection('gmail');
      setMobileMenuOpen(false);
    },
    [store.clients, store.bookings, store.venues]
  );

  const renderPrimaryCta = () => {
    if (portal === 'client') {
      if (clientSection === 'my_billing') {
        if (!store.currentClientAccount) {
          return (
            <button
              type="button"
              onClick={() => openRequireAuth('Sign in to view open invoices, settle balances, or download receipts.')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign In
            </button>
          );
        }
        return (
          <button
            type="button"
            onClick={() => openRecordPayment(undefined, true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
          >
            <CreditCard className="w-3.5 h-3.5" />
            Make a Payment
          </button>
        );
      }
      return (
        <button
          type="button"
          onClick={() => openClientBooking()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Book a Venue
        </button>
      );
    }

    // Strict admin gate check in header CTA
    if (!store.adminAuthorized) {
      return (
        <button
          type="button"
          onClick={() => setPortal('client')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          Client Portal
        </button>
      );
    }

    switch (adminSection) {
      case 'overview':
        return canManageBookingsAndVenues(store.adminRole) ? (
          <button
            type="button"
            onClick={() => openAdminNewBooking()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Booking
          </button>
        ) : (
          <button
            type="button"
            onClick={() => openRecordPayment(undefined, false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Record Payment
          </button>
        );
      case 'bookings':
        return canManageBookingsAndVenues(store.adminRole) ? (
          <button
            type="button"
            onClick={() => openAdminNewBooking()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Booking
          </button>
        ) : null;
      case 'resources':
        return canManageResources(store.adminRole) ? (
          <button
            type="button"
            onClick={() => {
              setEditingResource(null);
              setResourceDefaultCategory('vendor');
              setResourceModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Resource
          </button>
        ) : null;
      case 'clients':
        return (
          <button
            type="button"
            onClick={() => {
              setEditingClient(null);
              setClientModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Client
          </button>
        );
      case 'invoices':
        return canManageBillingAndPayments(store.adminRole) ? (
          <button
            type="button"
            onClick={() => openNewInvoice()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Invoice
          </button>
        ) : null;
      case 'payments':
        return canManageBillingAndPayments(store.adminRole) ? (
          <button
            type="button"
            onClick={() => openRecordPayment(undefined, false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Record Payment
          </button>
        ) : null;
      case 'gmail':
        return canManageBillingAndPayments(store.adminRole) ? (
          <button
            type="button"
            onClick={() => openNewInvoice()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Invoice
          </button>
        ) : null;
    }
  };

  const clientInvoices = store.currentClientAccount
    ? store.invoices.filter((i) => i.clientId === store.currentClientAccount!.clientId)
    : [];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
        <span className="text-base font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0">
          A&amp;A events
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Portal Switcher in Sidebar */}
      <div className="px-3 pt-3">
        <div
          className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
          role="tablist"
          aria-label="Application portal"
        >
          <button
            type="button"
            role="tab"
            aria-selected={portal === 'client'}
            onClick={() => {
              setPortal('client');
              setMobileMenuOpen(false);
            }}
            className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
              portal === 'client'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Client Portal
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={portal === 'admin'}
            onClick={() => {
              setPortal('admin');
              setMobileMenuOpen(false);
            }}
            className={`py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center justify-center gap-1 ${
              portal === 'admin'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {!store.adminAuthorized && <Lock className="w-3 h-3 text-slate-400" />}
            <span>Admin Side</span>
          </button>
        </div>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 p-3 space-y-1 overflow-y-auto">
        {portal === 'client'
          ? CLIENT_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = clientSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleClientNav(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })
          : ADMIN_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const allowed = store.adminAuthorized && canAccessAdminSection(store.adminRole, item.id);
              const active = allowed && adminSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!allowed}
                  title={
                    store.adminAuthorized && !allowed
                      ? `Restricted for ${STAFF_ROLE_LABELS[store.adminRole]}`
                      : undefined
                  }
                  onClick={() => {
                    if (!allowed) return;
                    setAdminSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {!allowed && <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                </button>
              );
            })}
      </nav>

      {/* Customer Service Contact Card */}
      <div className="mx-3 mb-3 p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Customer Service
        </p>
        <a
          href={`tel:${CUSTOMER_SERVICE_PHONE}`}
          className="flex items-center gap-2 text-xs font-mono font-medium text-slate-800 hover:text-emerald-700 transition-colors"
        >
          <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>{CUSTOMER_SERVICE_PHONE}</span>
        </a>
        <a
          href={`mailto:${CUSTOMER_SERVICE_EMAIL}`}
          className="flex items-center gap-2 text-xs text-slate-700 hover:text-emerald-700 transition-colors truncate"
        >
          <Mail className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span className="truncate">{CUSTOMER_SERVICE_EMAIL}</span>
        </a>
      </div>

      {/* Account Footer */}
      <div className="p-4 border-t border-slate-200 space-y-3">
        {portal === 'client' ? (
          store.currentClientAccount ? (
            <div className="space-y-2">
              <div className="text-xs">
                <p className="font-medium text-slate-900 truncate">
                  {store.currentClientAccount.company || store.currentClientAccount.name}
                </p>
                <p className="text-slate-500 truncate">{store.currentClientAccount.email}</p>
              </div>
              {clerkEnabled ? (
                <ClerkAwareSignOutButton
                  onSignOutLocal={async () => {
                    await store.signOutClientAccount();
                    setWelcomeAccount(null);
                    showToast('Signed out of Client Portal.');
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    store.signOutClientAccount();
                    setWelcomeAccount(null);
                    showToast('Signed out of Client Portal.');
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-slate-500">
                Sign in or create an account to book venues, view invoices, and manage payments.
              </p>
              {clerkKeyInvalid && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2 leading-relaxed">
                  Clerk key format check: set <span className="font-mono">VITE_CLERK_PUBLISHABLE_KEY</span> to your <span className="font-mono">pk_test_...</span> or <span className="font-mono">pk_live_...</span> key from Clerk Dashboard.
                </p>
              )}
              <button
                type="button"
                onClick={() =>
                  openRequireAuth('Sign in or register an A&A events client account to access booking and billing services.')
                }
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In / Register
              </button>
            </div>
          )
        ) : store.adminAuthorized ? (
          <div className="space-y-2">
            <div className="text-xs">
              <div className="flex items-center gap-1.5 font-medium text-slate-900">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span className="truncate">
                  {store.user?.displayName || STAFF_ROLE_LABELS[store.adminRole]}
                </span>
              </div>
              <p className="text-slate-500 truncate">
                {store.user?.email ||
                  (store.adminRole === 'event_manager'
                    ? EVENT_MANAGER_EMAIL
                    : store.adminRole === 'accounting_staff'
                    ? ACCOUNTING_STAFF_EMAIL
                    : ADMIN_PRIMARY_EMAIL)}
              </p>
            </div>
            {store.isCloudMode && store.venues.length === 0 && !store.loading && (
              <button
                type="button"
                onClick={store.seedCloudWorkspace}
                disabled={store.seedingCloud}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50"
              >
                <Building2 className="w-3.5 h-3.5" />
                {store.seedingCloud ? 'Loading Venues...' : 'Load Sample Venues'}
              </button>
            )}
            {!store.isCloudMode && store.adminRole === 'administrator' && (
              <button
                type="button"
                onClick={() => {
                  store.resetDemoWorkspace();
                  showToast('Sample Kenyan venue & resource data restored.');
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Sample Data
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                store.signOutAdmin();
                setWelcomeAccount(null);
                showToast('Admin session locked.');
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Lock &amp; Sign Out Admin
            </button>
          </div>
        ) : (
          <div className="space-y-2 text-xs text-slate-500">
            <div className="flex items-center gap-1.5 font-medium text-slate-700">
              <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>Admin Authentication Required</span>
            </div>
            <p>Sign in via the Admin Login gate to manage bookings, invoices, and records.</p>
          </div>
        )}
        {store.authError && (
          <p className="text-xs text-red-700">{store.authError}</p>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[256px] shrink-0 sticky top-0 h-screen no-print">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-[264px] max-w-full h-full z-50">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-8 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                A&amp;A events · {portal === 'client' ? 'Client Portal' : 'Admin'}
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate font-display">
                {portal === 'client'
                  ? CLIENT_SECTION_TITLES[clientSection]
                  : store.adminAuthorized
                  ? ADMIN_SECTION_TITLES[adminSection]
                  : 'Admin Authorization'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {clerkEnabled && <ClerkHeaderAuthControls />}
            {renderPrimaryCta()}
          </div>
        </header>

        {clerkEnabled && (
          <ClerkSessionBridge
            onAccountSynced={handleClerkSynced}
            onSignedOut={handleClerkSignedOut}
          />
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {store.loading ? (
            <div className="space-y-4">
              <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={`${portal}-${portal === 'client' ? clientSection : store.adminAuthorized ? adminSection : 'locked'}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
              >
                {portal === 'client' ? (
                  <ClientPortalView
                    section={clientSection}
                    venues={store.venues}
                    clients={store.clients}
                    bookings={store.bookings}
                    scheduleSlots={store.conflictScheduleBookings}
                    invoices={store.invoices}
                    payments={store.payments}
                    currentAccount={store.currentClientAccount}
                    welcomeAccount={welcomeAccount}
                    onDismissWelcome={() => setWelcomeAccount(null)}
                    onNavigate={handleClientNav}
                    onRequireAuth={openRequireAuth}
                    onBookVenue={openClientBooking}
                    onPreviewInvoice={(inv) => setPreviewInvoiceId(inv.id)}
                    onPayInvoice={(inv) => openRecordPayment(inv, true)}
                    gmailSlot={
                      <GmailWorkspaceView
                        portal="client"
                        accessToken={store.gmailAccessToken}
                        connectedEmail={store.gmailEmail}
                        clients={store.clients}
                        bookings={store.bookings}
                        invoices={store.invoices}
                        onConnectGmail={store.connectGmail}
                        onDisconnectGmail={store.disconnectGmail}
                        onAuthExpired={store.clearGmailSession}
                        onNotify={showToast}
                      />
                    }
                  />
                ) : !store.adminAuthorized ? (
                  <AdminAuthGate
                    isCloudMode={store.isCloudMode}
                    cloudUserEmail={store.user?.email}
                    cloudIsAdmin={store.cloudIsAdmin}
                    authError={store.authError}
                    onGoogleSignIn={async () => {
                      hadOppositeSessionRef.current = store.currentClientAccount ? 'client' : null;
                      setWelcomeAccount(null);
                      await store.handleSignIn();
                    }}
                    onSignOut={async () => {
                      await store.signOutAdmin();
                      setWelcomeAccount(null);
                    }}
                    onLocalAdminSignIn={async (email, password) => {
                      hadOppositeSessionRef.current = store.currentClientAccount ? 'client' : null;
                      setWelcomeAccount(null);
                      return store.signInAdmin(email, password);
                    }}
                    onReturnToClient={() => setPortal('client')}
                    onSuccess={() => {
                      const hadClient = hadOppositeSessionRef.current === 'client';
                      hadOppositeSessionRef.current = null;
                      showToast(
                        hadClient
                          ? 'Admin Side unlocked. Active Client session was automatically signed out.'
                          : 'Admin Side unlocked.'
                      );
                    }}
                  />
                ) : (
                  <>
                    {adminSection === 'overview' && (
                      <OverviewView
                        venues={store.venues}
                        clients={store.clients}
                        bookings={store.bookings}
                        invoices={store.invoices}
                        payments={store.payments}
                        activities={store.activities}
                        canManageBookings={canManageBookingsAndVenues(store.adminRole)}
                        canManageBilling={canManageBillingAndPayments(store.adminRole)}
                        onNavigate={setAdminSection}
                        onCreateInvoiceFromBooking={(booking) => openNewInvoice({ booking })}
                        onPreviewInvoice={(inv) => setPreviewInvoiceId(inv.id)}
                        onRecordPayment={(inv) => openRecordPayment(inv, false)}
                      />
                    )}

                    {adminSection === 'bookings' && canManageBookingsAndVenues(store.adminRole) && (
                      <BookingsView
                        venues={store.venues}
                        clients={store.clients}
                        bookings={store.bookings}
                        invoices={store.invoices}
                        canCreateInvoice={canManageBillingAndPayments(store.adminRole)}
                        onNewBooking={openAdminNewBooking}
                        onEditBooking={openEditBooking}
                        onUpdateBookingStatus={store.updateBookingStatus}
                        onCreateInvoiceFromBooking={(booking) => openNewInvoice({ booking })}
                        onPreviewInvoice={(inv) => setPreviewInvoiceId(inv.id)}
                        onNewVenue={() => {
                          setEditingVenue(null);
                          setVenueModalOpen(true);
                        }}
                        onEditVenue={(venue) => {
                          setEditingVenue(venue);
                          setVenueModalOpen(true);
                        }}
                      />
                    )}

                    {adminSection === 'resources' && canManageResources(store.adminRole) && (
                      <ResourcesView
                        resources={store.resources}
                        bookings={store.bookings}
                        canManage={canManageResources(store.adminRole)}
                        onNewResource={(defaultCategory) => {
                          setEditingResource(null);
                          setResourceDefaultCategory(defaultCategory ?? 'vendor');
                          setResourceModalOpen(true);
                        }}
                        onEditResource={(res) => {
                          setEditingResource(res);
                          setResourceModalOpen(true);
                        }}
                        onDeleteResource={async (id) => {
                          await store.deleteResource(id);
                          showToast('Resource removed from inventory.');
                        }}
                      />
                    )}

                    {adminSection === 'clients' && (
                      <ClientsView
                        clients={store.clients}
                        bookings={store.bookings}
                        invoices={store.invoices}
                        onNewClient={() => {
                          setEditingClient(null);
                          setClientModalOpen(true);
                        }}
                        onEditClient={(client) => {
                          setEditingClient(client);
                          setClientModalOpen(true);
                        }}
                        onDeleteClient={store.deleteClient}
                        onNewInvoiceForClient={(clientId) => openNewInvoice({ clientId })}
                      />
                    )}

                    {adminSection === 'invoices' && canManageBillingAndPayments(store.adminRole) && (
                      <InvoicesView
                        invoices={store.invoices}
                        clients={store.clients}
                        bookings={store.bookings}
                        venues={store.venues}
                        payments={store.payments}
                        onNewInvoice={() => openNewInvoice()}
                        onEditInvoice={openEditInvoice}
                        onPreviewInvoice={(inv) => setPreviewInvoiceId(inv.id)}
                        onRecordPayment={(inv) => openRecordPayment(inv, false)}
                        onUpdateInvoiceStatus={store.updateInvoiceStatus}
                        onEmailInvoice={handleEmailInvoice}
                      />
                    )}

                    {adminSection === 'payments' && canManageBillingAndPayments(store.adminRole) && (
                      <PaymentsView
                        payments={store.payments}
                        invoices={store.invoices}
                        clients={store.clients}
                        bookings={store.bookings}
                        venues={store.venues}
                        onRecordPayment={() => openRecordPayment(undefined, false)}
                        onPreviewInvoice={(inv) => setPreviewInvoiceId(inv.id)}
                        onDeletePayment={store.deletePayment}
                      />
                    )}

                    {adminSection === 'gmail' && (
                      <GmailWorkspaceView
                        portal="admin"
                        accessToken={store.gmailAccessToken}
                        connectedEmail={store.gmailEmail}
                        clients={store.clients}
                        bookings={store.bookings}
                        invoices={store.invoices}
                        composePrefill={gmailComposePrefill}
                        onClearPrefill={() => setGmailComposePrefill(null)}
                        onConnectGmail={store.connectGmail}
                        onDisconnectGmail={store.disconnectGmail}
                        onAuthExpired={store.clearGmailSession}
                        onNotify={showToast}
                      />
                    )}
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>

      {/* Live Celebratory Toast */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 max-w-sm bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg border border-slate-800 flex items-center gap-2.5 text-xs no-print"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-medium leading-snug">{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              aria-label="Dismiss notification"
              className="ml-1 text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modals */}
      <ClientAuthModal
        open={authModalOpen}
        reason={authReason}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingAuthAction(null);
        }}
        onSignIn={async (email, password) => {
          hadOppositeSessionRef.current = store.adminAuthorized ? 'admin' : null;
          setWelcomeAccount(null);
          return store.signInClientAccount(email, password);
        }}
        onRegister={async (input) => {
          hadOppositeSessionRef.current = store.adminAuthorized ? 'admin' : null;
          return store.registerClientAccount(input);
        }}
        onVerifyCode={store.verifyClientEmailCode}
        onResendCode={store.resendClientVerificationCode}
        onGoogleSignIn={async () => {
          hadOppositeSessionRef.current = store.adminAuthorized ? 'admin' : null;
          setWelcomeAccount(null);
          await store.handleSignIn();
        }}
        onRegisterSuccess={(account) => {
          const hadAdmin = hadOppositeSessionRef.current === 'admin';
          hadOppositeSessionRef.current = null;
          setWelcomeAccount(account);
          showToast(
            hadAdmin
              ? `Welcome to A&A events, ${account.name}! Admin session was automatically signed out.`
              : `Welcome to A&A events, ${account.name}! Your account has been created.`
          );
        }}
        onSuccess={(meta) => {
          if (!meta?.isNewAccount) {
            const hadAdmin = hadOppositeSessionRef.current === 'admin';
            hadOppositeSessionRef.current = null;
            showToast(
              hadAdmin
                ? 'Signed in to Client Portal. Admin session was automatically signed out.'
                : 'Signed in to A&A events Client Portal.'
            );
          }
          pendingAuthAction?.();
          setPendingAuthAction(null);
        }}
      />

      <BookingModal
        open={bookingModalOpen}
        booking={editingBooking}
        preselectedVenueId={preselectedVenueId}
        lockedClientId={bookingClientPortalMode ? store.currentClientAccount?.clientId : undefined}
        hideExistingEventTitles={bookingClientPortalMode}
        venues={store.venues}
        resources={store.resources}
        clients={store.clients}
        existingBookings={store.conflictScheduleBookings}
        onClose={() => setBookingModalOpen(false)}
        onSave={handleSaveBooking}
      />

      <VenueModal
        open={venueModalOpen}
        venue={editingVenue}
        onClose={() => setVenueModalOpen(false)}
        onSave={async (payload) => {
          await store.saveVenue(payload);
          showToast(`Venue "${payload.name}" saved.`);
        }}
      />

      <ResourceModal
        open={resourceModalOpen}
        resource={editingResource}
        defaultCategory={resourceDefaultCategory}
        onClose={() => setResourceModalOpen(false)}
        onSave={async (payload) => {
          await store.saveResource(payload);
          showToast(`Resource "${payload.name}" saved.`);
        }}
      />

      <ClientModal
        open={clientModalOpen}
        client={editingClient}
        onClose={() => setClientModalOpen(false)}
        onSave={async (payload) => {
          await store.saveClient(payload);
          showToast(`Client "${payload.company || payload.name}" saved.`);
        }}
      />

      <InvoiceModal
        open={invoiceModalOpen}
        invoice={editingInvoice}
        preselectedBooking={invoicePreselectBooking}
        preselectedClientId={invoicePreselectClientId}
        clients={store.clients}
        bookings={store.bookings}
        venues={store.venues}
        existingInvoices={store.invoices}
        onClose={() => setInvoiceModalOpen(false)}
        onSave={async (payload) => {
          await store.saveInvoice(payload);
          showToast(`Invoice ${payload.invoiceNumber} saved.`);
        }}
      />

      <InvoicePreviewModal
        invoice={previewInvoice}
        client={previewInvoice ? store.clients.find((c) => c.id === previewInvoice.clientId) : undefined}
        booking={previewInvoice ? store.bookings.find((b) => b.id === previewInvoice.bookingId) : undefined}
        venue={
          previewInvoice
            ? (() => {
                const bk = store.bookings.find((b) => b.id === previewInvoice.bookingId);
                return bk ? store.venues.find((v) => v.id === bk.venueId) : undefined;
              })()
            : undefined
        }
        payments={store.payments}
        onClose={() => setPreviewInvoiceId(null)}
        onRecordPayment={(inv) => openRecordPayment(inv, portal === 'client')}
        onEmailInvoice={portal === 'admin' ? handleEmailInvoice : undefined}
      />

      <PaymentModal
        open={paymentModalOpen}
        preselectedInvoice={paymentPreselectInvoice}
        invoices={paymentClientScoped ? clientInvoices : store.invoices}
        clients={store.clients}
        onClose={() => setPaymentModalOpen(false)}
        onSave={async (payload) => {
          const saved = await store.recordPayment(payload);
          showToast(
            `${formatCurrency(payload.amount)} confirmed via ${payload.method.toUpperCase()} — Admin ledger synced.`
          );
          return saved;
        }}
        onDownloadReceipt={handleDownloadPaymentReceipt}
      />
    </div>
  );
}

export default function App({
  clerkEnabled = false,
  clerkKeyInvalid = false,
}: {
  clerkEnabled?: boolean;
  clerkKeyInvalid?: boolean;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <AtriumWorkspace clerkEnabled={clerkEnabled} clerkKeyInvalid={clerkKeyInvalid} />
      </ErrorBoundary>
    </MotionConfig>
  );
}
