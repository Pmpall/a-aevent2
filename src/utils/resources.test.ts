import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Booking, EventResource } from '../types.ts';
import {
  calculateAllocationsTotal,
  getAvailableResourceQuantity,
  validateBookingAllocations,
} from './resources.ts';

const paSystem: EventResource = {
  id: 'res_pa',
  name: 'Line-Array PA System',
  category: 'equipment',
  specialty: 'Sound & AV',
  totalQuantity: 2,
  unitRate: 18000,
  status: 'available',
  notes: '',
};

const leadCoord: EventResource = {
  id: 'res_staff',
  name: 'Grace Wambui (Lead Coordinator)',
  category: 'staff',
  specialty: 'Event Coordination',
  totalQuantity: 1,
  unitRate: 12000,
  status: 'available',
  notes: '',
};

const baseBookings: Booking[] = [
  {
    id: 'bk_a',
    ownerId: 'demo',
    venueId: 'ven_conservatory',
    clientId: 'cli_1',
    eventTitle: 'Morning Summit',
    eventType: 'Conference',
    eventDate: '2026-12-20',
    startTime: '09:00',
    endTime: '13:00',
    guestCount: 100,
    status: 'confirmed',
    quotedTotal: 100000,
    notes: '',
    allocations: [
      {
        resourceId: 'res_pa',
        resourceName: 'Line-Array PA System',
        category: 'equipment',
        quantity: 1,
        unitRate: 18000,
      },
      {
        resourceId: 'res_staff',
        resourceName: 'Grace Wambui (Lead Coordinator)',
        category: 'staff',
        quantity: 1,
        unitRate: 12000,
      },
    ],
  },
];

describe('Resource allocation & conflict checks', () => {
  it('computes remaining equipment quantity across overlapping active bookings', () => {
    const availOverlap = getAvailableResourceQuantity(
      paSystem,
      { eventDate: '2026-12-20', startTime: '11:00', endTime: '15:00' },
      baseBookings
    );
    assert.equal(availOverlap, 1);

    const availAdjacent = getAvailableResourceQuantity(
      paSystem,
      { eventDate: '2026-12-20', startTime: '13:00', endTime: '17:00' },
      baseBookings
    );
    assert.equal(availAdjacent, 2);
  });

  it('prevents double-assigning single-capacity staff during overlapping times', () => {
    const check = validateBookingAllocations(
      [
        {
          resourceId: 'res_staff',
          resourceName: 'Grace Wambui (Lead Coordinator)',
          category: 'staff',
          quantity: 1,
          unitRate: 12000,
        },
      ],
      [paSystem, leadCoord],
      { eventDate: '2026-12-20', startTime: '10:00', endTime: '12:00', status: 'confirmed' },
      baseBookings
    );
    assert.equal(check.valid, false);
    assert.equal(check.errors.length, 1);
  });

  it('calculates total resource allocation charges cleanly', () => {
    const total = calculateAllocationsTotal([
      {
        resourceId: 'res_pa',
        resourceName: 'Line-Array PA System',
        category: 'equipment',
        quantity: 2,
        unitRate: 18000,
      },
      {
        resourceId: 'res_staff',
        resourceName: 'Grace Wambui',
        category: 'staff',
        quantity: 1,
        unitRate: 12000,
      },
    ]);
    assert.equal(total, 48000);
  });
});
