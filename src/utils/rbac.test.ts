import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessAdminSection,
  canManageBillingAndPayments,
  canManageBookingsAndVenues,
  canManageResources,
} from './rbac.ts';

describe('Admin role-based access control (RBAC)', () => {
  it('grants administrator access to every section and capability', () => {
    assert.equal(canAccessAdminSection('administrator', 'bookings'), true);
    assert.equal(canAccessAdminSection('administrator', 'resources'), true);
    assert.equal(canAccessAdminSection('administrator', 'invoices'), true);
    assert.equal(canAccessAdminSection('administrator', 'payments'), true);
    assert.equal(canManageBookingsAndVenues('administrator'), true);
    assert.equal(canManageResources('administrator'), true);
    assert.equal(canManageBillingAndPayments('administrator'), true);
  });

  it('scopes event_manager to operations and resources, excluding invoices/payments ledger', () => {
    assert.equal(canAccessAdminSection('event_manager', 'overview'), true);
    assert.equal(canAccessAdminSection('event_manager', 'bookings'), true);
    assert.equal(canAccessAdminSection('event_manager', 'resources'), true);
    assert.equal(canAccessAdminSection('event_manager', 'clients'), true);
    assert.equal(canAccessAdminSection('event_manager', 'invoices'), false);
    assert.equal(canAccessAdminSection('event_manager', 'payments'), false);
    assert.equal(canManageBookingsAndVenues('event_manager'), true);
    assert.equal(canManageResources('event_manager'), true);
    assert.equal(canManageBillingAndPayments('event_manager'), false);
  });

  it('scopes accounting_staff to billing, payments, and clients, excluding venue/resource setup', () => {
    assert.equal(canAccessAdminSection('accounting_staff', 'overview'), true);
    assert.equal(canAccessAdminSection('accounting_staff', 'invoices'), true);
    assert.equal(canAccessAdminSection('accounting_staff', 'payments'), true);
    assert.equal(canAccessAdminSection('accounting_staff', 'clients'), true);
    assert.equal(canAccessAdminSection('accounting_staff', 'bookings'), false);
    assert.equal(canAccessAdminSection('accounting_staff', 'resources'), false);
    assert.equal(canManageBillingAndPayments('accounting_staff'), true);
    assert.equal(canManageBookingsAndVenues('accounting_staff'), false);
    assert.equal(canManageResources('accounting_staff'), false);
  });
});
