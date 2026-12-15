import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  clearGmailAccessToken,
  connectGmailWithGoogle,
  db,
  getGmailAccessToken,
  getGmailConnectedEmail,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from '../firebase/client';
import { buildSeedAccounts, buildSeedData } from '../data/seedData';
import type {
  AutomatedActivityEvent,
  AvailabilitySlot,
  Booking,
  BookingResourceAllocation,
  Client,
  ClientAccount,
  EventResource,
  Invoice,
  Payment,
  RegistrationVerificationChallenge,
  StaffRole,
  Venue,
} from '../types';
import {
  calculateInvoiceTotals,
  calculatePaymentSummary,
  createId,
  formatDisplayTime,
  generateNextInvoiceNumber,
  getCurrentTimeHHMM,
  hasBookingConflict,
  roundCurrency,
} from '../utils/billing';
import {
  calculateAllocationsTotal,
  validateBookingAllocations,
} from '../utils/resources';

import {
  ACCOUNTING_STAFF_EMAIL,
  ACCOUNTING_STAFF_PASSCODE,
  ADMIN_PRIMARY_EMAIL,
  CUSTOMER_SERVICE_EMAIL,
  EVENT_MANAGER_EMAIL,
  EVENT_MANAGER_PASSCODE,
  LOCAL_DEMO_ADMIN_PASSCODE,
} from '../constants/support';

const LOCAL_STORAGE_KEY = 'aa_events_workspace_v3';
const LOCAL_CLIENT_SESSION_KEY = 'aa_events_active_client_v1';
const LOCAL_ADMIN_SESSION_KEY = 'aa_events_admin_session_v1';
const LOCAL_ADMIN_ROLE_KEY = 'aa_events_admin_role_v1';
const GMAIL_ONLY_SESSION_HINT_KEY = 'aa_events_gmail_only_auth_v1';
const BROADCAST_CHANNEL_NAME = 'aa_events_sync';
export const ADMIN_EMAIL = ADMIN_PRIMARY_EMAIL;

function loadGmailOnlyHint(): boolean {
  try {
    return sessionStorage.getItem(GMAIL_ONLY_SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function saveGmailOnlyHint(enabled: boolean): void {
  try {
    if (enabled) {
      sessionStorage.setItem(GMAIL_ONLY_SESSION_HINT_KEY, '1');
    } else {
      sessionStorage.removeItem(GMAIL_ONLY_SESSION_HINT_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

interface WorkspaceData {
  venues: Venue[];
  resources: EventResource[];
  clients: Client[];
  bookings: Booking[];
  invoices: Invoice[];
  payments: Payment[];
  accounts: ClientAccount[];
  activities: AutomatedActivityEvent[];
}

function buildInitialWorkspace(): WorkspaceData {
  const seeded = buildSeedData('demo_user');
  const seedAccounts = buildSeedAccounts();
  return {
    ...seeded,
    accounts: seedAccounts,
    activities: [
      {
        id: 'act_seed_1',
        type: 'payment_received',
        title: 'MPESA payment received from Savannah Architecture Studio',
        detail: 'INV-2026-002 · Ksh 101,500.00 (Ref: ULC7R2N9WX)',
        timestamp: '2026-12-04T14:20:00Z',
      },
      {
        id: 'act_seed_2',
        type: 'booking_created',
        title: 'Booking & invoice synced for Nairobi Venture Partners',
        detail: 'Q1 Founder Workshop & Brunch · Foundry Timber Loft',
        timestamp: '2026-12-09T09:45:00Z',
      },
    ],
  };
}

function loadLocalWorkspace(): WorkspaceData {
  const seeded = buildInitialWorkspace();
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceData>;
      if (
        Array.isArray(parsed.venues) &&
        Array.isArray(parsed.clients) &&
        Array.isArray(parsed.bookings) &&
        Array.isArray(parsed.invoices) &&
        Array.isArray(parsed.payments)
      ) {
        // Merge any new Kenyan venues added in seedData without overwriting user edits
        const existingVenueIds = new Set(parsed.venues.map((v) => v.id));
        const missingVenues = seeded.venues.filter((v) => !existingVenueIds.has(v.id));
        const mergedVenues = [...parsed.venues, ...missingVenues];

        // Backfill or merge Kenyan vendors, staff & equipment resources
        const hadResources = Array.isArray(parsed.resources);
        const existingResources = hadResources ? parsed.resources! : [];
        const existingResourceIds = new Set(existingResources.map((r) => r.id));
        const missingResources = seeded.resources.filter((r) => !existingResourceIds.has(r.id));
        const mergedResources = hadResources
          ? [...existingResources, ...missingResources]
          : seeded.resources;

        // Backfill sample allocations on seeded bookings if missing
        const seedBookingMap = new Map(seeded.bookings.map((b) => [b.id, b]));
        let backfilledAllocations = false;
        const mergedBookings = parsed.bookings.map((b) => {
          if (b.allocations !== undefined) return b;
          const seedBk = seedBookingMap.get(b.id);
          if (seedBk?.allocations) {
            backfilledAllocations = true;
            return { ...b, allocations: seedBk.allocations };
          }
          return b;
        });

        // Backfill missing paymentTime on existing seeded payments
        const seedPaymentMap = new Map(seeded.payments.map((p) => [p.id, p]));
        const mergedPayments = parsed.payments.map((p) => {
          if (p.paymentTime) return p;
          const seedPay = seedPaymentMap.get(p.id);
          return seedPay?.paymentTime ? { ...p, paymentTime: seedPay.paymentTime } : p;
        });

        const merged: WorkspaceData = {
          venues: mergedVenues,
          resources: mergedResources,
          clients: parsed.clients,
          bookings: mergedBookings,
          invoices: parsed.invoices,
          payments: mergedPayments,
          accounts: Array.isArray(parsed.accounts) ? parsed.accounts : buildSeedAccounts(),
          activities: Array.isArray(parsed.activities) ? parsed.activities : [],
        };
        if (
          missingVenues.length > 0 ||
          !hadResources ||
          missingResources.length > 0 ||
          backfilledAllocations
        ) {
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged));
        }
        return merged;
      }
    }
  } catch {
    // Ignore storage read failures
  }
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seeded));
  } catch {
    // Ignore storage write failures
  }
  return seeded;
}

function saveLocalWorkspace(data: WorkspaceData) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.postMessage({ type: 'workspace_updated' });
      channel.close();
    }
  } catch {
    // Ignore storage write failures
  }
}

function loadLocalSessionAccountId(): string | null {
  try {
    return localStorage.getItem(LOCAL_CLIENT_SESSION_KEY);
  } catch {
    return null;
  }
}

function saveLocalSessionAccountId(id: string | null) {
  try {
    if (id) {
      localStorage.setItem(LOCAL_CLIENT_SESSION_KEY, id);
    } else {
      localStorage.removeItem(LOCAL_CLIENT_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function loadLocalAdminAuthorized(): boolean {
  try {
    return localStorage.getItem(LOCAL_ADMIN_SESSION_KEY) === 'authorized';
  } catch {
    return false;
  }
}

function saveLocalAdminAuthorized(authorized: boolean) {
  try {
    if (authorized) {
      localStorage.setItem(LOCAL_ADMIN_SESSION_KEY, 'authorized');
    } else {
      localStorage.removeItem(LOCAL_ADMIN_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function loadLocalAdminRole(): StaffRole {
  try {
    const val = localStorage.getItem(LOCAL_ADMIN_ROLE_KEY);
    if (val === 'event_manager' || val === 'accounting_staff' || val === 'administrator') {
      return val;
    }
  } catch {
    // Ignore storage errors
  }
  return 'administrator';
}

function saveLocalAdminRole(role: StaffRole | null) {
  try {
    if (role) {
      localStorage.setItem(LOCAL_ADMIN_ROLE_KEY, role);
    } else {
      localStorage.removeItem(LOCAL_ADMIN_ROLE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

const sanitizeStr = (val: string, max: number) => (val ?? '').trim().slice(0, max);

export class VerificationRequiredError extends Error {
  challenge: RegistrationVerificationChallenge;
  constructor(message: string, challenge: RegistrationVerificationChallenge) {
    super(message);
    this.challenge = challenge;
  }
}

export function useEventBillingStore() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [cloudIsAdmin, setCloudIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [seedingCloud, setSeedingCloud] = useState(false);
  const [availabilitySlots, setAvailabilitySlots] = useState<AvailabilitySlot[]>([]);

  // In-memory-only Gmail OAuth access token state (never written to web storage)
  const [gmailAccessToken, setGmailAccessToken] = useState<string | null>(() =>
    getGmailAccessToken()
  );
  const [gmailEmail, setGmailEmail] = useState<string | null>(() => getGmailConnectedEmail());
  const [gmailOnlyMode, setGmailOnlyMode] = useState<boolean>(() => loadGmailOnlyHint());
  const gmailOnlyRef = useRef<boolean>(loadGmailOnlyHint());

  // Python backend session restored via HttpOnly cookie (/api/auth/me)
  const [backendAccount, setBackendAccount] = useState<ClientAccount | null>(null);

  const [data, setData] = useState<WorkspaceData>(() => loadLocalWorkspace());
  const [localSessionAccountId, setLocalSessionAccountId] = useState<string | null>(() =>
    loadLocalSessionAccountId()
  );
  const [localAdminAuthorized, setLocalAdminAuthorized] = useState<boolean>(() =>
    loadLocalAdminAuthorized()
  );
  const [localAdminRole, setLocalAdminRole] = useState<StaffRole>(() => loadLocalAdminRole());

  // Cross-tab automated sync for Local workspace
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_STORAGE_KEY && !user) {
        setData(loadLocalWorkspace());
      }
      if (e.key === LOCAL_CLIENT_SESSION_KEY && !user) {
        setLocalSessionAccountId(loadLocalSessionAccountId());
      }
      if (e.key === LOCAL_ADMIN_SESSION_KEY && !user) {
        setLocalAdminAuthorized(loadLocalAdminAuthorized());
      }
      if (e.key === LOCAL_ADMIN_ROLE_KEY && !user) {
        setLocalAdminRole(loadLocalAdminRole());
      }
    };
    window.addEventListener('storage', handleStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.onmessage = () => {
        if (!user) {
          setData(loadLocalWorkspace());
        }
      };
    }

    return () => {
      window.removeEventListener('storage', handleStorage);
      if (channel) channel.close();
    };
  }, [user]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        if (gmailOnlyRef.current) {
          // Gmail-only OAuth connection: preserve active Local/Python Admin or Client session
          setCloudIsAdmin(false);
          setLoading(false);
          setAuthReady(true);
          return;
        }
        let isAdminFlag =
          firebaseUser.email?.toLowerCase() === ADMIN_EMAIL && firebaseUser.emailVerified;
        if (!isAdminFlag && firebaseUser.emailVerified) {
          try {
            const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
            if (adminSnap.exists()) {
              isAdminFlag = true;
            }
          } catch {
            // Not an admin doc
          }
        }
        setCloudIsAdmin(isAdminFlag);
        // Auto-logout any active session on the opposite side
        if (isAdminFlag) {
          saveLocalSessionAccountId(null);
          setLocalSessionAccountId(null);
          setBackendAccount(null);
        } else {
          saveLocalAdminAuthorized(false);
          setLocalAdminAuthorized(false);
          saveLocalAdminRole(null);
          setLocalAdminRole('administrator');
        }
      } else {
        clearGmailAccessToken();
        setGmailAccessToken(null);
        setGmailEmail(null);
        gmailOnlyRef.current = false;
        saveGmailOnlyHint(false);
        setGmailOnlyMode(false);
        setCloudIsAdmin(false);
        setData(loadLocalWorkspace());
        setLoading(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const uid = gmailOnlyMode ? null : user?.uid ?? null;
  const isCloudMode = Boolean(authReady && uid);
  const adminAuthorized = isCloudMode ? cloudIsAdmin : localAdminAuthorized;
  const adminRole: StaffRole = isCloudMode ? 'administrator' : localAdminRole;

  // Publicly subscribe to venues & availability slots in Cloud mode when user signs in,
  // or if user is on cloud mode; in local mode venues & availability come from local data.
  useEffect(() => {
    if (!authReady || !uid) {
      setLoading(false);
      return;
    }

    void testConnection();
    setLoading(true);
    setSyncError(null);
    const loadedFlags = {
      venues: false,
      clients: false,
      bookings: false,
      invoices: false,
      payments: false,
      availability: false,
    };

    const markLoaded = (key: keyof typeof loadedFlags) => {
      loadedFlags[key] = true;
      if (Object.values(loadedFlags).every(Boolean)) {
        setLoading(false);
      }
    };

    // Ensure user & client profile exist in Firestore for non-admin clients
    const ensureCloudClientProfile = async () => {
      if (!user) return;
      const userRef = doc(db, 'users', user.uid);
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          await setDoc(userRef, {
            id: user.uid,
            uid: user.uid,
            name: sanitizeStr(user.displayName || user.email?.split('@')[0] || 'Client', 120),
            company: '',
            email: sanitizeStr(user.email || 'client@example.com', 160),
            phone: '',
            billingAddress: '',
            role: cloudIsAdmin ? 'admin' : 'client',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        if (!cloudIsAdmin) {
          const clientId = `cli_${user.uid}`;
          const clientRef = doc(db, 'clients', clientId);
          const clientSnap = await getDoc(clientRef);
          if (!clientSnap.exists()) {
            await setDoc(clientRef, {
              id: clientId,
              ownerId: user.uid,
              name: sanitizeStr(user.displayName || user.email?.split('@')[0] || 'Client', 120),
              company: '',
              email: sanitizeStr(user.email || 'client@example.com', 160),
              phone: '',
              billingAddress: '',
              notes: 'Self-registered client portal account',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      }
    };

    ensureCloudClientProfile();

    const unsubVenues = onSnapshot(
      query(collection(db, 'venues'), limit(100)),
      (snap) => {
        const venues = snap.docs.map((d) => d.data() as Venue);
        setData((prev) => ({ ...prev, venues }));
        markLoaded('venues');
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'venues');
      }
    );

    const unsubAvailability = onSnapshot(
      query(collection(db, 'availability'), limit(200)),
      (snap) => {
        const slots = snap.docs.map((d) => d.data() as AvailabilitySlot);
        setAvailabilitySlots(slots);
        markLoaded('availability');
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'availability');
      }
    );

    const clientsQuery = cloudIsAdmin
      ? query(collection(db, 'clients'), limit(100))
      : query(collection(db, 'clients'), where('ownerId', '==', uid), limit(100));

    const bookingsQuery = cloudIsAdmin
      ? query(collection(db, 'bookings'), limit(100))
      : query(collection(db, 'bookings'), where('ownerId', '==', uid), limit(100));

    const invoicesQuery = cloudIsAdmin
      ? query(collection(db, 'invoices'), limit(100))
      : query(collection(db, 'invoices'), where('ownerId', '==', uid), limit(100));

    const paymentsQuery = cloudIsAdmin
      ? query(collection(db, 'payments'), limit(100))
      : query(collection(db, 'payments'), where('ownerId', '==', uid), limit(100));

    const unsubClients = onSnapshot(
      clientsQuery,
      (snap) => {
        const clients = snap.docs.map((d) => d.data() as Client);
        setData((prev) => ({ ...prev, clients }));
        markLoaded('clients');
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'clients');
      }
    );

    const unsubBookings = onSnapshot(
      bookingsQuery,
      (snap) => {
        const bookings = snap.docs.map((d) => d.data() as Booking);
        setData((prev) => ({ ...prev, bookings }));
        markLoaded('bookings');
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'bookings');
      }
    );

    const unsubInvoices = onSnapshot(
      invoicesQuery,
      (snap) => {
        const invoices = snap.docs.map((d) => d.data() as Invoice);
        setData((prev) => ({ ...prev, invoices }));
        markLoaded('invoices');
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'invoices');
      }
    );

    const unsubPayments = onSnapshot(
      paymentsQuery,
      (snap) => {
        const payments = snap.docs.map((d) => d.data() as Payment);
        setData((prev) => ({ ...prev, payments }));
        markLoaded('payments');
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'payments');
      }
    );

    return () => {
      unsubVenues();
      unsubAvailability();
      unsubClients();
      unsubBookings();
      unsubInvoices();
      unsubPayments();
    };
  }, [authReady, uid, user, cloudIsAdmin]);

  const updateLocal = useCallback((updater: (prev: WorkspaceData) => WorkspaceData) => {
    setData((prev) => {
      const next = updater(prev);
      saveLocalWorkspace(next);
      return next;
    });
  }, []);

  // Derive active ClientAccount across Python Backend, Cloud, & Local modes
  // When signed in on Admin side, Client account is always logged out
  const currentClientAccount: ClientAccount | null = useMemo(() => {
    if (adminAuthorized) return null;
    if (backendAccount) return backendAccount;
    if (isCloudMode && user) {
      if (cloudIsAdmin) return null;
      const matchedClient =
        data.clients.find((c) => c.id === `cli_${user.uid}`) || data.clients[0];
      return {
        id: user.uid,
        clientId: matchedClient?.id ?? `cli_${user.uid}`,
        name: matchedClient?.name || user.displayName || 'Client Account',
        company: matchedClient?.company || '',
        email: matchedClient?.email || user.email || '',
        phone: matchedClient?.phone || '',
        billingAddress: matchedClient?.billingAddress || '',
        role: 'client',
      };
    }
    if (!localSessionAccountId) return null;
    return data.accounts.find((a) => a.id === localSessionAccountId) ?? null;
  }, [adminAuthorized, backendAccount, isCloudMode, user, cloudIsAdmin, data.clients, data.accounts, localSessionAccountId]);

  // All conflict-relevant booking slots (combining non-PII availability in Cloud mode)
  const conflictScheduleBookings: Booking[] = useMemo(() => {
    if (!isCloudMode || availabilitySlots.length === 0) {
      return data.bookings;
    }
    const bookingMap = new Map(data.bookings.map((b) => [b.id, b]));
    return availabilitySlots.map((slot) => {
      const ownBooking = bookingMap.get(slot.bookingId);
      if (ownBooking) return ownBooking;
      return {
        id: slot.bookingId,
        ownerId: slot.ownerId,
        venueId: slot.venueId,
        clientId: '',
        eventTitle: 'Reserved time slot',
        eventType: 'Reserved',
        eventDate: slot.eventDate,
        startTime: slot.startTime,
        endTime: slot.endTime,
        guestCount: 1,
        status: slot.status,
        quotedTotal: 0,
        notes: '',
      };
    });
  }, [isCloudMode, availabilitySlots, data.bookings]);

  const handleSignIn = useCallback(async () => {
    setAuthError(null);
    gmailOnlyRef.current = false;
    saveGmailOnlyHint(false);
    setGmailOnlyMode(false);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
    }
  }, []);

  const connectGmail = useCallback(async () => {
    setAuthError(null);
    const preserveLocalOrPythonMode = !isCloudMode;
    if (preserveLocalOrPythonMode) {
      gmailOnlyRef.current = true;
      saveGmailOnlyHint(true);
      setGmailOnlyMode(true);
    }
    try {
      const connected = await connectGmailWithGoogle();
      setGmailAccessToken(connected.accessToken);
      setGmailEmail(connected.email);
      return connected;
    } catch (err) {
      if (preserveLocalOrPythonMode && !auth.currentUser) {
        gmailOnlyRef.current = false;
        saveGmailOnlyHint(false);
        setGmailOnlyMode(false);
      }
      throw err;
    }
  }, [isCloudMode]);

  const clearGmailSession = useCallback(() => {
    clearGmailAccessToken();
    setGmailAccessToken(null);
    setGmailEmail(null);
  }, []);

  const disconnectGmail = useCallback(async () => {
    clearGmailAccessToken();
    setGmailAccessToken(null);
    setGmailEmail(null);
    if (gmailOnlyRef.current && user) {
      gmailOnlyRef.current = false;
      saveGmailOnlyHint(false);
      setGmailOnlyMode(false);
      await signOutUser();
    }
  }, [user]);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    clearGmailAccessToken();
    setGmailAccessToken(null);
    setGmailEmail(null);
    saveLocalSessionAccountId(null);
    setLocalSessionAccountId(null);
    saveLocalAdminAuthorized(false);
    setLocalAdminAuthorized(false);
    saveLocalAdminRole(null);
    setLocalAdminRole('administrator');
    try {
      if (user) {
        await signOutUser();
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  }, [user]);

  const revokeBackendSession = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
    } catch {
      // Ignore network errors during logout cleanup
    }
  }, []);

  const signInAdmin = useCallback(
    async (email: string, passcode: string) => {
      if (isCloudMode) {
        if (!cloudIsAdmin) {
          throw new Error(
            `Cloud admin access requires signing in via Google with ${ADMIN_PRIMARY_EMAIL}.`
          );
        }
        await revokeBackendSession();
        setBackendAccount(null);
        saveLocalSessionAccountId(null);
        setLocalSessionAccountId(null);
        return true;
      }
      const normalizedEmail = sanitizeStr(email, 160).toLowerCase();
      const cleanPasscode = (passcode ?? '').trim().toUpperCase();

      let matchedRole: StaffRole | null = null;
      let expectedPasscode = LOCAL_DEMO_ADMIN_PASSCODE;

      if (
        normalizedEmail === ADMIN_PRIMARY_EMAIL.toLowerCase() ||
        normalizedEmail === CUSTOMER_SERVICE_EMAIL.toLowerCase()
      ) {
        matchedRole = 'administrator';
        expectedPasscode = LOCAL_DEMO_ADMIN_PASSCODE;
      } else if (normalizedEmail === EVENT_MANAGER_EMAIL.toLowerCase()) {
        matchedRole = 'event_manager';
        expectedPasscode = EVENT_MANAGER_PASSCODE;
      } else if (normalizedEmail === ACCOUNTING_STAFF_EMAIL.toLowerCase()) {
        matchedRole = 'accounting_staff';
        expectedPasscode = ACCOUNTING_STAFF_PASSCODE;
      }

      if (!matchedRole) {
        throw new Error(
          `Unauthorized staff email. Use ${ADMIN_PRIMARY_EMAIL}, ${EVENT_MANAGER_EMAIL}, or ${ACCOUNTING_STAFF_EMAIL}.`
        );
      }
      if (cleanPasscode !== expectedPasscode) {
        throw new Error(`Invalid access passcode for ${normalizedEmail}. Expected ${expectedPasscode}.`);
      }

      // Auto-logout client session when Admin/Staff logs in
      await revokeBackendSession();
      setBackendAccount(null);
      saveLocalSessionAccountId(null);
      setLocalSessionAccountId(null);
      saveLocalAdminRole(matchedRole);
      setLocalAdminRole(matchedRole);
      saveLocalAdminAuthorized(true);
      setLocalAdminAuthorized(true);
      return true;
    },
    [isCloudMode, cloudIsAdmin, revokeBackendSession]
  );

  const signOutAdmin = useCallback(async () => {
    setAuthError(null);
    clearGmailAccessToken();
    setGmailAccessToken(null);
    setGmailEmail(null);
    saveLocalAdminAuthorized(false);
    setLocalAdminAuthorized(false);
    saveLocalAdminRole(null);
    setLocalAdminRole('administrator');
    if (user) {
      await signOutUser();
    }
  }, [user]);

  const syncVerifiedClientToWorkspace = useCallback(
    (account: ClientAccount, isNewRegistration: boolean) => {
      updateLocal((prev) => {
        const existsClient = prev.clients.some(
          (c) => c.id === account.clientId || c.email.toLowerCase() === account.email.toLowerCase()
        );
        const nextClients = existsClient
          ? prev.clients
          : [
              {
                id: account.clientId,
                ownerId: account.id,
                name: account.name,
                company: account.company,
                email: account.email,
                phone: account.phone,
                billingAddress: account.billingAddress,
                notes: 'Email verified via Client Portal',
              },
              ...prev.clients,
            ];

        const nextActivities = isNewRegistration
          ? [
              {
                id: createId('act'),
                type: 'booking_created' as const,
                title: `New verified client account: ${account.company || account.name}`,
                detail: `${account.email} · Verified & synced to Admin Clients directory`,
                timestamp: new Date().toISOString(),
              },
              ...prev.activities,
            ].slice(0, 30)
          : prev.activities;

        return {
          ...prev,
          clients: nextClients,
          activities: nextActivities,
        };
      });
    },
    [updateLocal]
  );

  // Restore remembered Python backend client session & sync verified clients on startup
  useEffect(() => {
    if (!authReady || isCloudMode) return;
    let cancelled = false;

    const restoreSessionAndClients = async () => {
      try {
        const clientsRes = await fetch('/api/clients/verified', {
          credentials: 'same-origin',
        });
        if (!cancelled && clientsRes.ok) {
          const clientsPayload = (await clientsRes.json()) as {
            ok?: boolean;
            clients?: ClientAccount[];
          };
          const verifiedList = clientsPayload.clients;
          if (clientsPayload.ok && Array.isArray(verifiedList) && verifiedList.length > 0) {
            updateLocal((prev) => {
              const knownIds = new Set(prev.clients.map((c) => c.id));
              const knownEmails = new Set(prev.clients.map((c) => c.email.toLowerCase()));
              const missing = verifiedList
                .filter(
                  (acc) =>
                    !knownIds.has(acc.clientId) && !knownEmails.has(acc.email.toLowerCase())
                )
                .map((acc) => ({
                  id: acc.clientId,
                  ownerId: acc.id,
                  name: acc.name,
                  company: acc.company,
                  email: acc.email,
                  phone: acc.phone,
                  billingAddress: acc.billingAddress,
                  notes: 'Verified Client Portal account',
                }));
              if (missing.length === 0) return prev;
              return {
                ...prev,
                clients: [...missing, ...prev.clients],
              };
            });
          }
        }
      } catch {
        // Ignore non-fatal directory sync failure
      }

      if (localAdminAuthorized) {
        if (!cancelled) {
          setBackendAccount(null);
          void revokeBackendSession();
        }
        return;
      }

      try {
        const meRes = await fetch('/api/auth/me', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!cancelled && meRes.ok) {
          const mePayload = (await meRes.json()) as {
            ok?: boolean;
            account?: ClientAccount;
          };
          if (mePayload.ok && mePayload.account) {
            setBackendAccount(mePayload.account);
            syncVerifiedClientToWorkspace(mePayload.account, false);
          }
        }
      } catch {
        // Session not active or backend restarting
      }
    };

    void restoreSessionAndClients();
    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    isCloudMode,
    localAdminAuthorized,
    revokeBackendSession,
    syncVerifiedClientToWorkspace,
    updateLocal,
  ]);

  const registerClientAccount = useCallback(
    async (input: {
      name: string;
      company: string;
      email: string;
      phone: string;
      billingAddress: string;
      password: string;
    }): Promise<RegistrationVerificationChallenge> => {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(input),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        email?: string;
        name?: string;
        deliveryMode?: 'smtp' | 'preview';
        expiresInMinutes?: number;
        previewCode?: string;
        smtpFallback?: boolean;
        fallbackReason?: string;
      };
      if (!res.ok || !payload.ok || !payload.email) {
        throw new Error(payload.error || 'Unable to register client account.');
      }
      return {
        email: payload.email,
        name: payload.name || input.name,
        deliveryMode: payload.deliveryMode || 'preview',
        expiresInMinutes: payload.expiresInMinutes || 10,
        previewCode: payload.previewCode,
        smtpFallback: payload.smtpFallback,
        fallbackReason: payload.fallbackReason,
      };
    },
    []
  );

  const verifyClientEmailCode = useCallback(
    async (email: string, code: string): Promise<ClientAccount> => {
      const res = await fetch('/api/auth/verify-code', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ email, code }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        account?: ClientAccount;
      };
      if (!res.ok || !payload.ok || !payload.account) {
        throw new Error(payload.error || 'Unable to verify email code.');
      }

      // Auto-logout any active Admin session when verified Client activates
      saveLocalAdminAuthorized(false);
      setLocalAdminAuthorized(false);
      saveLocalAdminRole(null);
      setLocalAdminRole('administrator');
      if (user && cloudIsAdmin) {
        await signOutUser();
      }

      setBackendAccount(payload.account);
      saveLocalSessionAccountId(null);
      setLocalSessionAccountId(null);
      syncVerifiedClientToWorkspace(payload.account, true);
      return payload.account;
    },
    [user, cloudIsAdmin, syncVerifiedClientToWorkspace]
  );

  const resendClientVerificationCode = useCallback(
    async (email: string): Promise<RegistrationVerificationChallenge> => {
      const res = await fetch('/api/auth/resend-code', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ email }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        email?: string;
        deliveryMode?: 'smtp' | 'preview';
        expiresInMinutes?: number;
        previewCode?: string;
        smtpFallback?: boolean;
        fallbackReason?: string;
      };
      if (!res.ok || !payload.ok || !payload.email) {
        throw new Error(payload.error || 'Unable to resend verification code.');
      }
      return {
        email: payload.email,
        name: '',
        deliveryMode: payload.deliveryMode || 'preview',
        expiresInMinutes: payload.expiresInMinutes || 10,
        previewCode: payload.previewCode,
        smtpFallback: payload.smtpFallback,
        fallbackReason: payload.fallbackReason,
      };
    },
    []
  );

  const signInClientAccount = useCallback(
    async (email: string, password: string): Promise<ClientAccount> => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ email, password }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        requiresVerification?: boolean;
        email?: string;
        deliveryMode?: 'smtp' | 'preview';
        expiresInMinutes?: number;
        previewCode?: string;
        smtpFallback?: boolean;
        fallbackReason?: string;
        account?: ClientAccount;
      };

      if (res.status === 403 && payload.requiresVerification && payload.email) {
        throw new VerificationRequiredError(
          payload.error || 'Please verify your email address before signing in.',
          {
            email: payload.email,
            name: '',
            deliveryMode: payload.deliveryMode || 'preview',
            expiresInMinutes: payload.expiresInMinutes || 10,
            previewCode: payload.previewCode,
            smtpFallback: payload.smtpFallback,
            fallbackReason: payload.fallbackReason,
          }
        );
      }

      if (!res.ok || !payload.ok || !payload.account) {
        throw new Error(
          payload.error || 'Invalid email or password. Please check your credentials or create an account.'
        );
      }

      // Auto-logout any active Admin session when Client signs in
      saveLocalAdminAuthorized(false);
      setLocalAdminAuthorized(false);
      saveLocalAdminRole(null);
      setLocalAdminRole('administrator');
      if (user && cloudIsAdmin) {
        await signOutUser();
      }

      setBackendAccount(payload.account);
      saveLocalSessionAccountId(null);
      setLocalSessionAccountId(null);
      syncVerifiedClientToWorkspace(payload.account, false);
      return payload.account;
    },
    [user, cloudIsAdmin, syncVerifiedClientToWorkspace]
  );

  const signOutClientAccount = useCallback(async () => {
    clearGmailAccessToken();
    setGmailAccessToken(null);
    setGmailEmail(null);
    await revokeBackendSession();
    setBackendAccount(null);
    saveLocalSessionAccountId(null);
    setLocalSessionAccountId(null);
    if (user) {
      await signOutUser();
    }
  }, [user, revokeBackendSession]);

  const applyClerkAccount = useCallback(
    (account: ClientAccount | null) => {
      if (!account) {
        setBackendAccount((prev) => (prev?.clerkUserId ? null : prev));
        return;
      }
      saveLocalAdminAuthorized(false);
      setLocalAdminAuthorized(false);
      saveLocalAdminRole(null);
      setLocalAdminRole('administrator');
      setBackendAccount(account);
      saveLocalSessionAccountId(null);
      setLocalSessionAccountId(null);
      syncVerifiedClientToWorkspace(account, false);
    },
    [syncVerifiedClientToWorkspace]
  );

  const seedCloudWorkspace = useCallback(async () => {
    if (!uid) return;
    setSeedingCloud(true);
    setSyncError(null);
    try {
      const seed = buildSeedData(uid);
      const batch = writeBatch(db);
      for (const v of seed.venues) {
        batch.set(doc(db, 'venues', v.id), {
          ...v,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const c of seed.clients) {
        batch.set(doc(db, 'clients', c.id), {
          ...c,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();

      const batch2 = writeBatch(db);
      for (const b of seed.bookings) {
        const { allocations: _localAllocations, ...cloudBooking } = b;
        batch2.set(doc(db, 'bookings', b.id), {
          ...cloudBooking,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch2.set(doc(db, 'availability', `avail_${b.id}`), {
          id: `avail_${b.id}`,
          bookingId: b.id,
          ownerId: uid,
          venueId: b.venueId,
          eventDate: b.eventDate,
          startTime: b.startTime,
          endTime: b.endTime,
          status: b.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const inv of seed.invoices) {
        batch2.set(doc(db, 'invoices', inv.id), {
          ...inv,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch2.commit();

      const batch3 = writeBatch(db);
      for (const pay of seed.payments) {
        batch3.set(doc(db, 'payments', pay.id), {
          ...pay,
          createdAt: serverTimestamp(),
        });
      }
      await batch3.commit();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to seed cloud data.');
      handleFirestoreError(err, OperationType.WRITE, 'workspace/seed');
    } finally {
      setSeedingCloud(false);
    }
  }, [uid]);

  const resetDemoWorkspace = useCallback(() => {
    if (uid) return;
    const initial = buildInitialWorkspace();
    saveLocalWorkspace(initial);
    setData(initial);
  }, [uid]);

  // --- Venue Mutations ---
  const saveVenue = useCallback(
    async (venueInput: Omit<Venue, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }) => {
      const id = venueInput.id && venueInput.id.length > 0 ? venueInput.id : createId('ven');
      const isEdit = data.venues.some((v) => v.id === id);
      const payload: Venue = {
        id,
        ownerId: uid ?? 'demo_user',
        name: sanitizeStr(venueInput.name, 120),
        location: sanitizeStr(venueInput.location, 160),
        capacity: Math.max(1, Math.min(100000, Math.round(Number(venueInput.capacity) || 1))),
        hourlyRate: Math.max(0, roundCurrency(Number(venueInput.hourlyRate) || 0)),
        dayRate: Math.max(0, roundCurrency(Number(venueInput.dayRate) || 0)),
        amenities: venueInput.amenities.slice(0, 12).map((a) => sanitizeStr(a, 60)).filter(Boolean),
        status: venueInput.status,
        imageUrl: sanitizeStr(venueInput.imageUrl, 500),
      };

      if (!uid) {
        updateLocal((prev) => ({
          ...prev,
          venues: isEdit
            ? prev.venues.map((v) => (v.id === id ? payload : v))
            : [payload, ...prev.venues],
        }));
        return payload;
      }

      try {
        if (isEdit) {
          await updateDoc(doc(db, 'venues', id), {
            name: payload.name,
            location: payload.location,
            capacity: payload.capacity,
            hourlyRate: payload.hourlyRate,
            dayRate: payload.dayRate,
            amenities: payload.amenities,
            status: payload.status,
            imageUrl: payload.imageUrl,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'venues', id), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return payload;
      } catch (err) {
        handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `venues/${id}`);
      }
    },
    [data.venues, uid, updateLocal]
  );

  // --- Client Mutations ---
  const saveClient = useCallback(
    async (clientInput: Omit<Client, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }) => {
      const id = clientInput.id && clientInput.id.length > 0 ? clientInput.id : createId('cli');
      const isEdit = data.clients.some((c) => c.id === id);
      const payload: Client = {
        id,
        ownerId: uid ?? 'demo_user',
        name: sanitizeStr(clientInput.name, 120),
        company: sanitizeStr(clientInput.company, 120),
        email: sanitizeStr(clientInput.email, 160),
        phone: sanitizeStr(clientInput.phone, 40),
        billingAddress: sanitizeStr(clientInput.billingAddress, 250),
        notes: sanitizeStr(clientInput.notes, 1000),
      };

      if (!uid) {
        updateLocal((prev) => ({
          ...prev,
          clients: isEdit
            ? prev.clients.map((c) => (c.id === id ? payload : c))
            : [payload, ...prev.clients],
        }));
        return payload;
      }

      try {
        if (isEdit) {
          await updateDoc(doc(db, 'clients', id), {
            name: payload.name,
            company: payload.company,
            email: payload.email,
            phone: payload.phone,
            billingAddress: payload.billingAddress,
            notes: payload.notes,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'clients', id), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return payload;
      } catch (err) {
        handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `clients/${id}`);
      }
    },
    [data.clients, uid, updateLocal]
  );

  const deleteClient = useCallback(
    async (clientId: string) => {
      if (!uid) {
        updateLocal((prev) => ({
          ...prev,
          clients: prev.clients.filter((c) => c.id !== clientId),
        }));
        return;
      }
      try {
        await deleteDoc(doc(db, 'clients', clientId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `clients/${clientId}`);
      }
    },
    [uid, updateLocal]
  );

  // --- Resource (Vendors, Staff, Equipment) Mutations ---
  const saveResource = useCallback(
    async (resourceInput: Omit<EventResource, 'id'> & { id?: string }) => {
      const id = resourceInput.id && resourceInput.id.length > 0 ? resourceInput.id : createId('res');
      const isEdit = data.resources.some((r) => r.id === id);
      const payload: EventResource = {
        id,
        name: sanitizeStr(resourceInput.name, 120),
        category: resourceInput.category,
        specialty: sanitizeStr(resourceInput.specialty, 140),
        contactEmail: resourceInput.contactEmail ? sanitizeStr(resourceInput.contactEmail, 160) : undefined,
        contactPhone: resourceInput.contactPhone ? sanitizeStr(resourceInput.contactPhone, 40) : undefined,
        totalQuantity: Math.max(1, Math.min(10000, Math.round(Number(resourceInput.totalQuantity) || 1))),
        unitRate: Math.max(0, roundCurrency(Number(resourceInput.unitRate) || 0)),
        status: resourceInput.status,
        notes: sanitizeStr(resourceInput.notes, 500),
      };

      updateLocal((prev) => ({
        ...prev,
        resources: isEdit
          ? prev.resources.map((r) => (r.id === id ? payload : r))
          : [payload, ...prev.resources],
        activities: !isEdit
          ? [
              {
                id: createId('act'),
                type: 'booking_created' as const,
                title: `New ${payload.category} added: ${payload.name}`,
                detail: `${payload.specialty} · Qty ${payload.totalQuantity} @ Ksh ${payload.unitRate.toLocaleString('en-KE')}`,
                timestamp: new Date().toISOString(),
              },
              ...prev.activities,
            ].slice(0, 30)
          : prev.activities,
      }));
      return payload;
    },
    [data.resources, updateLocal]
  );

  const deleteResource = useCallback(
    async (resourceId: string) => {
      updateLocal((prev) => ({
        ...prev,
        resources: prev.resources.filter((r) => r.id !== resourceId),
      }));
    },
    [updateLocal]
  );

  // --- Booking Mutations ---
  const saveBooking = useCallback(
    async (
      bookingInput: Omit<Booking, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string },
      options?: { source?: 'client' | 'admin'; autoInvoice?: boolean }
    ) => {
      const id = bookingInput.id && bookingInput.id.length > 0 ? bookingInput.id : createId('bk');
      const isEdit = data.bookings.some((b) => b.id === id);
      const cleanAllocations: BookingResourceAllocation[] = (bookingInput.allocations ?? [])
        .filter((a) => Number(a.quantity) > 0)
        .slice(0, 25)
        .map((a) => ({
          resourceId: sanitizeStr(a.resourceId, 64),
          resourceName: sanitizeStr(a.resourceName, 120),
          category: a.category,
          quantity: Math.max(1, Math.round(Number(a.quantity) || 1)),
          unitRate: Math.max(0, roundCurrency(Number(a.unitRate) || 0)),
        }));

      const payload: Booking = {
        id,
        ownerId: uid ?? 'demo_user',
        venueId: sanitizeStr(bookingInput.venueId, 128),
        clientId: sanitizeStr(bookingInput.clientId, 128),
        eventTitle: sanitizeStr(bookingInput.eventTitle, 140),
        eventType: sanitizeStr(bookingInput.eventType, 60),
        eventDate: sanitizeStr(bookingInput.eventDate, 10),
        startTime: sanitizeStr(bookingInput.startTime, 5),
        endTime: sanitizeStr(bookingInput.endTime, 5),
        guestCount: Math.max(1, Math.min(100000, Math.round(Number(bookingInput.guestCount) || 1))),
        status: bookingInput.status,
        quotedTotal: Math.max(0, roundCurrency(Number(bookingInput.quotedTotal) || 0)),
        notes: sanitizeStr(bookingInput.notes, 1000),
        allocations: cleanAllocations,
      };

      const conflictCheck = hasBookingConflict(
        {
          id,
          venueId: payload.venueId,
          eventDate: payload.eventDate,
          startTime: payload.startTime,
          endTime: payload.endTime,
          status: payload.status,
        },
        conflictScheduleBookings
      );
      if (conflictCheck.conflict) {
        throw new Error(conflictCheck.reason || 'Double booking detected for this venue and time slot.');
      }

      const allocationCheck = validateBookingAllocations(
        cleanAllocations,
        data.resources,
        {
          id,
          eventDate: payload.eventDate,
          startTime: payload.startTime,
          endTime: payload.endTime,
          status: payload.status,
        },
        data.bookings
      );
      if (!allocationCheck.valid) {
        throw new Error(allocationCheck.errors[0] || 'Resource allocation exceeds available stock for this slot.');
      }

      const venue = data.venues.find((v) => v.id === payload.venueId);
      const client = data.clients.find((c) => c.id === payload.clientId);

      // Prepare optional auto-generated invoice with itemized venue & resource line items
      let autoInvoice: Invoice | null = null;
      if (!isEdit && options?.autoInvoice) {
        const allocationsTotal = calculateAllocationsTotal(cleanAllocations);
        const venuePortion = roundCurrency(Math.max(0, payload.quotedTotal - allocationsTotal));
        const lineItems = [
          ...(venuePortion > 0 || cleanAllocations.length === 0
            ? [
                {
                  id: createId('li'),
                  description: `${venue?.name || 'Venue Rental'} — ${payload.eventTitle} (${payload.startTime}–${payload.endTime})`,
                  quantity: 1,
                  unitPrice: cleanAllocations.length === 0 ? payload.quotedTotal : venuePortion,
                },
              ]
            : []),
          ...cleanAllocations.map((alloc) => ({
            id: createId('li'),
            description: `${
              alloc.category === 'vendor'
                ? 'Vendor'
                : alloc.category === 'staff'
                ? 'Staff'
                : 'Equipment'
            } · ${alloc.resourceName}`,
            quantity: alloc.quantity,
            unitPrice: alloc.unitRate,
          })),
        ];
        const totals = calculateInvoiceTotals(lineItems, 16, 0);
        autoInvoice = {
          id: createId('inv'),
          ownerId: uid ?? 'demo_user',
          invoiceNumber: generateNextInvoiceNumber(data.invoices),
          bookingId: payload.id,
          clientId: payload.clientId,
          issueDate: '2026-12-11',
          dueDate: payload.eventDate,
          lineItems,
          taxRate: 16,
          discount: totals.discount,
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          amountPaid: 0,
          balanceDue: totals.totalAmount,
          status: options.source === 'client' ? 'sent' : 'draft',
          notes:
            options.source === 'client'
              ? 'Issued automatically upon client portal booking submission. Settle balance to confirm booking.'
              : 'Draft invoice generated from venue booking.',
        };
      }

      if (!uid) {
        const activity: AutomatedActivityEvent | null = !isEdit
          ? {
              id: createId('act'),
              type: 'booking_created',
              title:
                options?.source === 'client'
                  ? `Client booking submitted: ${payload.eventTitle}`
                  : `Booking created: ${payload.eventTitle}`,
              detail: `${client?.company || client?.name || 'Client'} · ${venue?.name || 'Venue'} on ${payload.eventDate}${
                cleanAllocations.length > 0 ? ` · ${cleanAllocations.length} resource(s)` : ''
              }${autoInvoice ? ` · Auto-issued ${autoInvoice.invoiceNumber}` : ''}`,
              timestamp: new Date().toISOString(),
            }
          : null;

        updateLocal((prev) => ({
          ...prev,
          bookings: isEdit
            ? prev.bookings.map((b) => (b.id === id ? payload : b))
            : [payload, ...prev.bookings],
          invoices: autoInvoice ? [autoInvoice, ...prev.invoices] : prev.invoices,
          activities: activity ? [activity, ...prev.activities].slice(0, 30) : prev.activities,
        }));
        return payload;
      }

      try {
        const { allocations: _omitAllocations, ...firestoreBooking } = payload;
        const batch = writeBatch(db);
        const availId = `avail_${id}`;
        if (isEdit) {
          batch.update(doc(db, 'bookings', id), {
            venueId: firestoreBooking.venueId,
            clientId: firestoreBooking.clientId,
            eventTitle: firestoreBooking.eventTitle,
            eventType: firestoreBooking.eventType,
            eventDate: firestoreBooking.eventDate,
            startTime: firestoreBooking.startTime,
            endTime: firestoreBooking.endTime,
            guestCount: firestoreBooking.guestCount,
            status: firestoreBooking.status,
            quotedTotal: firestoreBooking.quotedTotal,
            notes: firestoreBooking.notes,
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'availability', availId), {
            venueId: firestoreBooking.venueId,
            eventDate: firestoreBooking.eventDate,
            startTime: firestoreBooking.startTime,
            endTime: firestoreBooking.endTime,
            status: firestoreBooking.status,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'bookings', id), {
            ...firestoreBooking,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'availability', availId), {
            id: availId,
            bookingId: id,
            ownerId: firestoreBooking.ownerId,
            venueId: firestoreBooking.venueId,
            eventDate: firestoreBooking.eventDate,
            startTime: firestoreBooking.startTime,
            endTime: firestoreBooking.endTime,
            status: firestoreBooking.status,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (autoInvoice) {
            batch.set(doc(db, 'invoices', autoInvoice.id), {
              ...autoInvoice,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
        return payload;
      } catch (err) {
        handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `bookings/${id}`);
      }
    },
    [data.bookings, data.venues, data.clients, data.invoices, data.resources, conflictScheduleBookings, uid, updateLocal]
  );

  const updateBookingStatus = useCallback(
    async (bookingId: string, status: Booking['status']) => {
      const target = data.bookings.find((b) => b.id === bookingId);
      if (target && status !== 'cancelled') {
        const conflictCheck = hasBookingConflict({ ...target, status }, conflictScheduleBookings);
        if (conflictCheck.conflict) {
          throw new Error(conflictCheck.reason || 'Cannot activate booking due to a venue conflict.');
        }
      }
      if (!uid) {
        updateLocal((prev) => ({
          ...prev,
          bookings: prev.bookings.map((b) => (b.id === bookingId ? { ...b, status } : b)),
        }));
        return;
      }
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'bookings', bookingId), {
          status,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'availability', `avail_${bookingId}`), {
          status,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `bookings/${bookingId}`);
      }
    },
    [data.bookings, conflictScheduleBookings, uid, updateLocal]
  );

  // --- Invoice Mutations ---
  const saveInvoice = useCallback(
    async (invoiceInput: Omit<Invoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }) => {
      const id = invoiceInput.id && invoiceInput.id.length > 0 ? invoiceInput.id : createId('inv');
      const isEdit = data.invoices.some((i) => i.id === id);
      const cleanItems = invoiceInput.lineItems.slice(0, 30).map((item) => ({
        id: sanitizeStr(item.id || createId('li'), 64),
        description: sanitizeStr(item.description, 200),
        quantity: Math.max(0, Number(item.quantity) || 0),
        unitPrice: Math.max(0, roundCurrency(Number(item.unitPrice) || 0)),
      }));

      const payload: Invoice = {
        id,
        ownerId: uid ?? 'demo_user',
        invoiceNumber: sanitizeStr(invoiceInput.invoiceNumber, 40),
        bookingId: sanitizeStr(invoiceInput.bookingId, 128),
        clientId: sanitizeStr(invoiceInput.clientId, 128),
        issueDate: sanitizeStr(invoiceInput.issueDate, 10),
        dueDate: sanitizeStr(invoiceInput.dueDate, 10),
        lineItems: cleanItems,
        taxRate: Math.min(100, Math.max(0, Number(invoiceInput.taxRate) || 0)),
        discount: Math.max(0, roundCurrency(Number(invoiceInput.discount) || 0)),
        subtotal: Math.max(0, roundCurrency(Number(invoiceInput.subtotal) || 0)),
        taxAmount: Math.max(0, roundCurrency(Number(invoiceInput.taxAmount) || 0)),
        totalAmount: Math.max(0, roundCurrency(Number(invoiceInput.totalAmount) || 0)),
        amountPaid: Math.max(0, roundCurrency(Number(invoiceInput.amountPaid) || 0)),
        balanceDue: Math.max(0, roundCurrency(Number(invoiceInput.balanceDue) || 0)),
        status: invoiceInput.status,
        notes: sanitizeStr(invoiceInput.notes, 1000),
      };

      if (!uid) {
        updateLocal((prev) => ({
          ...prev,
          invoices: isEdit
            ? prev.invoices.map((i) => (i.id === id ? payload : i))
            : [payload, ...prev.invoices],
        }));
        return payload;
      }

      try {
        if (isEdit) {
          await updateDoc(doc(db, 'invoices', id), {
            bookingId: payload.bookingId,
            clientId: payload.clientId,
            issueDate: payload.issueDate,
            dueDate: payload.dueDate,
            lineItems: payload.lineItems,
            taxRate: payload.taxRate,
            discount: payload.discount,
            subtotal: payload.subtotal,
            taxAmount: payload.taxAmount,
            totalAmount: payload.totalAmount,
            balanceDue: payload.balanceDue,
            status: payload.status,
            notes: payload.notes,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'invoices', id), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return payload;
      } catch (err) {
        handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `invoices/${id}`);
      }
    },
    [data.invoices, uid, updateLocal]
  );

  const updateInvoiceStatus = useCallback(
    async (invoiceId: string, status: Invoice['status']) => {
      if (!uid) {
        updateLocal((prev) => ({
          ...prev,
          invoices: prev.invoices.map((i) => (i.id === invoiceId ? { ...i, status } : i)),
        }));
        return;
      }
      try {
        await updateDoc(doc(db, 'invoices', invoiceId), {
          status,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `invoices/${invoiceId}`);
      }
    },
    [uid, updateLocal]
  );

  // --- Payment Mutations (atomic rollup to Invoice + auto-confirm pending booking) ---
  const recordPayment = useCallback(
    async (paymentInput: Omit<Payment, 'id' | 'ownerId' | 'createdAt'>) => {
      const targetInvoice = data.invoices.find((i) => i.id === paymentInput.invoiceId);
      if (!targetInvoice) {
        throw new Error('Selected invoice not found.');
      }
      if (targetInvoice.status === 'void') {
        throw new Error('Cannot record a payment against a voided invoice.');
      }

      const id = createId('pay');
      const amount = Math.max(0.01, roundCurrency(Number(paymentInput.amount) || 0));
      const paymentTime = sanitizeStr(paymentInput.paymentTime || getCurrentTimeHHMM(), 5);
      const newPayment: Payment = {
        id,
        ownerId: uid ?? 'demo_user',
        invoiceId: targetInvoice.id,
        clientId: targetInvoice.clientId,
        amount,
        paymentDate: sanitizeStr(paymentInput.paymentDate, 10),
        paymentTime,
        method: paymentInput.method,
        reference: sanitizeStr(paymentInput.reference, 80),
        notes: sanitizeStr(paymentInput.notes, 500),
      };

      const invoicePayments = [
        ...data.payments.filter((p) => p.invoiceId === targetInvoice.id),
        newPayment,
      ];
      const summary = calculatePaymentSummary(
        targetInvoice.totalAmount,
        invoicePayments,
        targetInvoice.status
      );

      const linkedBooking = targetInvoice.bookingId
        ? data.bookings.find((b) => b.id === targetInvoice.bookingId)
        : undefined;
      const shouldAutoConfirmBooking = Boolean(linkedBooking && linkedBooking.status === 'pending');

      const client = data.clients.find((c) => c.id === targetInvoice.clientId);

      if (!uid) {
        const payActivity: AutomatedActivityEvent = {
          id: createId('act'),
          type: 'payment_received',
          title: `Payment received from ${client?.company || client?.name || 'Client'}`,
          detail: `${targetInvoice.invoiceNumber} · Ksh ${amount.toLocaleString('en-KE', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })} at ${formatDisplayTime(paymentTime)} via ${paymentInput.method.toUpperCase()}${
            paymentInput.reference ? ` (${paymentInput.reference})` : ''
          }`,
          timestamp: new Date().toISOString(),
        };

        const confirmActivity: AutomatedActivityEvent | null = shouldAutoConfirmBooking && linkedBooking
          ? {
              id: createId('act'),
              type: 'booking_confirmed',
              title: `Booking auto-confirmed: ${linkedBooking.eventTitle}`,
              detail: `Automatically updated from pending to confirmed on payment receipt`,
              timestamp: new Date().toISOString(),
            }
          : null;

        updateLocal((prev) => ({
          ...prev,
          payments: [newPayment, ...prev.payments],
          invoices: prev.invoices.map((inv) =>
            inv.id === targetInvoice.id
              ? {
                  ...inv,
                  amountPaid: summary.amountPaid,
                  balanceDue: summary.balanceDue,
                  status: summary.status,
                }
              : inv
          ),
          bookings: shouldAutoConfirmBooking
            ? prev.bookings.map((b) =>
                b.id === linkedBooking!.id ? { ...b, status: 'confirmed' } : b
              )
            : prev.bookings,
          activities: [
            ...(confirmActivity ? [confirmActivity] : []),
            payActivity,
            ...prev.activities,
          ].slice(0, 30),
        }));
        return newPayment;
      }

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'payments', id), {
          ...newPayment,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'invoices', targetInvoice.id), {
          amountPaid: summary.amountPaid,
          balanceDue: summary.balanceDue,
          status: summary.status,
          updatedAt: serverTimestamp(),
        });
        if (shouldAutoConfirmBooking && linkedBooking) {
          batch.update(doc(db, 'bookings', linkedBooking.id), {
            status: 'confirmed',
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'availability', `avail_${linkedBooking.id}`), {
            status: 'confirmed',
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        return newPayment;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `payments/${id}`);
      }
    },
    [data.invoices, data.payments, data.bookings, data.clients, uid, updateLocal]
  );

  const deletePayment = useCallback(
    async (paymentId: string) => {
      const target = data.payments.find((p) => p.id === paymentId);
      if (!target) return;
      const targetInvoice = data.invoices.find((i) => i.id === target.invoiceId);
      const remainingPayments = data.payments.filter(
        (p) => p.invoiceId === target.invoiceId && p.id !== paymentId
      );

      const summary = targetInvoice
        ? calculatePaymentSummary(targetInvoice.totalAmount, remainingPayments, targetInvoice.status)
        : null;

      if (!uid) {
        updateLocal((prev) => ({
          ...prev,
          payments: prev.payments.filter((p) => p.id !== paymentId),
          invoices: targetInvoice && summary
            ? prev.invoices.map((inv) =>
                inv.id === targetInvoice.id
                  ? {
                      ...inv,
                      amountPaid: summary.amountPaid,
                      balanceDue: summary.balanceDue,
                      status: summary.status,
                    }
                  : inv
              )
            : prev.invoices,
        }));
        return;
      }

      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'payments', paymentId));
        if (targetInvoice && summary) {
          batch.update(doc(db, 'invoices', targetInvoice.id), {
            amountPaid: summary.amountPaid,
            balanceDue: summary.balanceDue,
            status: summary.status,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `payments/${paymentId}`);
      }
    },
    [data.invoices, data.payments, uid, updateLocal]
  );

  return {
    authReady,
    user,
    cloudIsAdmin,
    adminAuthorized,
    adminRole,
    isCloudMode,
    loading,
    authError,
    syncError,
    seedingCloud,
    venues: data.venues,
    resources: data.resources,
    clients: data.clients,
    bookings: data.bookings,
    invoices: data.invoices,
    payments: data.payments,
    accounts: data.accounts,
    activities: data.activities,
    currentClientAccount,
    conflictScheduleBookings,
    gmailAccessToken,
    gmailEmail,
    connectGmail,
    disconnectGmail,
    clearGmailSession,
    handleSignIn,
    handleSignOut,
    signInAdmin,
    signOutAdmin,
    registerClientAccount,
    verifyClientEmailCode,
    resendClientVerificationCode,
    signInClientAccount,
    signOutClientAccount,
    applyClerkAccount,
    seedCloudWorkspace,
    resetDemoWorkspace,
    saveVenue,
    saveResource,
    deleteResource,
    saveClient,
    deleteClient,
    saveBooking,
    updateBookingStatus,
    saveInvoice,
    updateInvoiceStatus,
    recordPayment,
    deletePayment,
  };
}
