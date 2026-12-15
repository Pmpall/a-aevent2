export type VenueStatus = 'available' | 'maintenance';
export type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled';
export type InvoiceStatus = 'draft' | 'sent' | 'partially_paid' | 'paid' | 'overdue' | 'void';
export type PaymentMethod = 'mpesa' | 'bank_transfer' | 'credit_card' | 'check' | 'wire' | 'cash';

export type PortalMode = 'client' | 'admin';
export type AppSection = 'overview' | 'bookings' | 'resources' | 'clients' | 'invoices' | 'payments' | 'gmail';
export type ClientSection = 'browse' | 'my_bookings' | 'my_billing' | 'gmail';
export type UserRole = 'client' | 'admin';
export type StaffRole = 'administrator' | 'event_manager' | 'accounting_staff';
export type ResourceCategory = 'vendor' | 'staff' | 'equipment';
export type ResourceStatus = 'available' | 'maintenance' | 'unavailable';
export type PeriodFilter = 'all' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface GmailComposePrefill {
  to: string;
  subject: string;
  body: string;
  key: number;
}

export interface Venue {
  id: string;
  ownerId: string;
  name: string;
  location: string;
  capacity: number;
  hourlyRate: number;
  dayRate: number;
  amenities: string[];
  status: VenueStatus;
  imageUrl: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Client {
  id: string;
  ownerId: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  billingAddress: string;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ClientAccount {
  id: string;
  clientId: string;
  clerkUserId?: string | null;
  name: string;
  company: string;
  email: string;
  phone: string;
  billingAddress: string;
  password?: string; // local sample account credential
  role: UserRole;
  emailVerified?: boolean;
  createdAt?: string;
}

export interface RegistrationVerificationChallenge {
  email: string;
  name: string;
  deliveryMode: 'smtp' | 'preview';
  expiresInMinutes: number;
  previewCode?: string;
  smtpFallback?: boolean;
  fallbackReason?: string;
}

export interface EventResource {
  id: string;
  name: string;
  category: ResourceCategory;
  specialty: string;
  contactEmail?: string;
  contactPhone?: string;
  totalQuantity: number;
  unitRate: number;
  status: ResourceStatus;
  notes: string;
}

export interface BookingResourceAllocation {
  resourceId: string;
  resourceName: string;
  category: ResourceCategory;
  quantity: number;
  unitRate: number;
}

export interface Booking {
  id: string;
  ownerId: string;
  venueId: string;
  clientId: string;
  eventTitle: string;
  eventType: string;
  eventDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  guestCount: number;
  status: BookingStatus;
  quotedTotal: number;
  notes: string;
  allocations?: BookingResourceAllocation[];
  createdAt?: string;
  updatedAt?: string;
}

export interface AvailabilitySlot {
  id: string;
  bookingId: string;
  ownerId: string;
  venueId: string;
  eventDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  status: BookingStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface Invoice {
  id: string;
  ownerId: string;
  invoiceNumber: string;
  bookingId: string;
  clientId: string;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  lineItems: InvoiceLineItem[];
  taxRate: number;
  discount: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  status: InvoiceStatus;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Payment {
  id: string;
  ownerId: string;
  invoiceId: string;
  clientId: string;
  amount: number;
  paymentDate: string; // YYYY-MM-DD
  paymentTime?: string; // HH:MM
  method: PaymentMethod;
  reference: string;
  notes: string;
  createdAt?: string;
}

export interface AutomatedActivityEvent {
  id: string;
  type: 'booking_created' | 'payment_received' | 'booking_confirmed';
  title: string;
  detail: string;
  timestamp: string;
}
