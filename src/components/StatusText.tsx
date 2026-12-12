import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  FileText,
  Send,
  Wrench,
} from 'lucide-react';
import type { BookingStatus, InvoiceStatus, PaymentMethod, VenueStatus } from '../types';

export function BookingStatusLabel({ status }: { status: BookingStatus }) {
  switch (status) {
    case 'confirmed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Confirmed
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Pending
        </span>
      );
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Completed
        </span>
      );
    case 'cancelled':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <Ban className="w-3.5 h-3.5 shrink-0" />
          Cancelled
        </span>
      );
  }
}

export function InvoiceStatusLabel({ status }: { status: InvoiceStatus }) {
  switch (status) {
    case 'paid':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Paid
        </span>
      );
    case 'partially_paid':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Partially Paid
        </span>
      );
    case 'sent':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 whitespace-nowrap">
          <Send className="w-3.5 h-3.5 shrink-0" />
          Sent
        </span>
      );
    case 'overdue':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          Overdue
        </span>
      );
    case 'draft':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap">
          <FileText className="w-3.5 h-3.5 shrink-0" />
          Draft
        </span>
      );
    case 'void':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 whitespace-nowrap">
          <Ban className="w-3.5 h-3.5 shrink-0" />
          Void
        </span>
      );
  }
}

export function VenueStatusLabel({ status }: { status: VenueStatus }) {
  if (status === 'available') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        Available
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
      <Wrench className="w-3.5 h-3.5 shrink-0" />
      Maintenance
    </span>
  );
}

export function formatPaymentMethod(method: PaymentMethod): string {
  switch (method) {
    case 'mpesa':
      return 'MPESA';
    case 'bank_transfer':
      return 'Bank Transfer';
    case 'credit_card':
      return 'Credit Card';
    case 'wire':
      return 'Wire Transfer';
    case 'check':
      return 'Check';
    case 'cash':
      return 'Cash';
  }
}
