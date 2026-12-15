import type { Booking, BookingResourceAllocation, EventResource } from '../types';
import { roundCurrency, timeToMinutes } from './billing';

export function timeRangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const sA = timeToMinutes(startA);
  const eA = timeToMinutes(endA);
  const sB = timeToMinutes(startB);
  const eB = timeToMinutes(endB);
  if (sA < 0 || eA <= sA || sB < 0 || eB <= sB) return false;
  return sA < eB && sB < eA;
}

export function getAllocatedResourceQuantity(
  resourceId: string,
  targetSlot: {
    id?: string;
    eventDate: string;
    startTime: string;
    endTime: string;
  },
  existingBookings: Booking[]
): number {
  let allocated = 0;
  for (const booking of existingBookings) {
    if (booking.id === targetSlot.id) continue;
    if (booking.status === 'cancelled') continue;
    if (booking.eventDate !== targetSlot.eventDate) continue;
    if (!timeRangesOverlap(targetSlot.startTime, targetSlot.endTime, booking.startTime, booking.endTime)) {
      continue;
    }
    const items = booking.allocations ?? [];
    for (const item of items) {
      if (item.resourceId === resourceId) {
        allocated += Math.max(0, Number(item.quantity) || 0);
      }
    }
  }
  return allocated;
}

export function getAvailableResourceQuantity(
  resource: EventResource,
  targetSlot: {
    id?: string;
    eventDate: string;
    startTime: string;
    endTime: string;
  },
  existingBookings: Booking[]
): number {
  if (resource.status !== 'available') return 0;
  const allocated = getAllocatedResourceQuantity(resource.id, targetSlot, existingBookings);
  return Math.max(0, resource.totalQuantity - allocated);
}

export function validateBookingAllocations(
  allocations: BookingResourceAllocation[],
  resources: EventResource[],
  targetSlot: {
    id?: string;
    eventDate: string;
    startTime: string;
    endTime: string;
    status?: Booking['status'];
  },
  existingBookings: Booking[]
): { valid: boolean; errors: string[] } {
  if (targetSlot.status === 'cancelled' || allocations.length === 0) {
    return { valid: true, errors: [] };
  }

  const resourceMap = new Map(resources.map((r) => [r.id, r]));
  const errors: string[] = [];

  for (const alloc of allocations) {
    if (alloc.quantity <= 0) continue;
    const resource = resourceMap.get(alloc.resourceId);
    if (!resource) {
      errors.push(`Resource "${alloc.resourceName}" no longer exists.`);
      continue;
    }
    if (resource.status !== 'available') {
      errors.push(`"${resource.name}" is currently marked ${resource.status}.`);
      continue;
    }
    const available = getAvailableResourceQuantity(resource, targetSlot, existingBookings);
    if (alloc.quantity > available) {
      errors.push(
        `Only ${available} unit(s) of "${resource.name}" available on ${targetSlot.eventDate} (${targetSlot.startTime}–${targetSlot.endTime}); requested ${alloc.quantity}.`
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

export function calculateAllocationsTotal(allocations: BookingResourceAllocation[] | undefined): number {
  if (!allocations || allocations.length === 0) return 0;
  return roundCurrency(
    allocations.reduce(
      (sum, item) => sum + Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.unitRate) || 0),
      0
    )
  );
}
