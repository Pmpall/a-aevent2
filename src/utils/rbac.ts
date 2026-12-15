import type { AppSection, StaffRole } from '../types';

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  administrator: 'Administrator',
  event_manager: 'Event Manager',
  accounting_staff: 'Accounting Staff',
};

export const STAFF_ROLE_DESCRIPTIONS: Record<StaffRole, string> = {
  administrator: 'Full access across operations, resources, billing, reports, and Gmail.',
  event_manager: 'Manages venues, bookings, vendors, staff, equipment, clients, and Gmail.',
  accounting_staff: 'Manages invoices, M-Pesa & bank payments, PDF receipts, clients, and Gmail.',
};

const ROLE_ALLOWED_SECTIONS: Record<StaffRole, ReadonlySet<AppSection>> = {
  administrator: new Set<AppSection>([
    'overview',
    'bookings',
    'resources',
    'clients',
    'invoices',
    'payments',
    'gmail',
  ]),
  event_manager: new Set<AppSection>([
    'overview',
    'bookings',
    'resources',
    'clients',
    'gmail',
  ]),
  accounting_staff: new Set<AppSection>([
    'overview',
    'clients',
    'invoices',
    'payments',
    'gmail',
  ]),
};

export function canAccessAdminSection(role: StaffRole, section: AppSection): boolean {
  return ROLE_ALLOWED_SECTIONS[role].has(section);
}

export function canManageBookingsAndVenues(role: StaffRole): boolean {
  return role === 'administrator' || role === 'event_manager';
}

export function canManageResources(role: StaffRole): boolean {
  return role === 'administrator' || role === 'event_manager';
}

export function canManageBillingAndPayments(role: StaffRole): boolean {
  return role === 'administrator' || role === 'accounting_staff';
}

export function getFirstAccessibleSection(role: StaffRole): AppSection {
  return 'overview';
}
