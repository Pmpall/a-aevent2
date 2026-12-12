import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Mail,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CUSTOMER_SERVICE_EMAIL,
  CUSTOMER_SERVICE_PHONE,
  MPESA_PAYBILL_NUMBER,
} from '../../constants/support';
import type { Client, Invoice, Payment, PaymentMethod } from '../../types';
import {
  formatCurrency,
  formatDisplayDate,
  formatDisplayTime,
  generateMpesaReceiptCode,
  getCurrentTimeHHMM,
  normalizeKenyanPhone,
} from '../../utils/billing';

interface PaymentModalProps {
  open: boolean;
  preselectedInvoice: Invoice | null;
  invoices: Invoice[];
  clients: Client[];
  onClose: () => void;
  onSave: (payload: Omit<Payment, 'id' | 'ownerId' | 'createdAt'>) => Promise<Payment | void>;
  onDownloadReceipt?: (payment: Payment, invoice: Invoice) => void;
}

type PaymentStep = 'entry' | 'stk_prompt' | 'success';
type MpesaMode = 'stk_prompt' | 'manual_code';

export function PaymentModal({
  open,
  preselectedInvoice,
  invoices,
  clients,
  onClose,
  onSave,
  onDownloadReceipt,
}: PaymentModalProps) {
  const payableInvoices = invoices.filter(
    (inv) => inv.status !== 'void' && inv.status !== 'paid' && inv.balanceDue > 0
  );
  const clientMap = new Map(clients.map((c) => [c.id, c]));

  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState(0);
  const [paymentDate, setPaymentDate] = useState('2026-12-11');
  const [paymentTime, setPaymentTime] = useState(() => getCurrentTimeHHMM());
  const [method, setMethod] = useState<PaymentMethod>('mpesa');
  const [mpesaMode, setMpesaMode] = useState<MpesaMode>('stk_prompt');
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [stkPin, setStkPin] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [step, setStep] = useState<PaymentStep>('entry');
  const [completedPayment, setCompletedPayment] = useState<Payment | null>(null);
  const [completedInvoiceSnapshot, setCompletedInvoiceSnapshot] = useState<Invoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const target = preselectedInvoice || payableInvoices[0] || null;
    if (target) {
      setInvoiceId(target.id);
      setAmount(target.balanceDue);
      const targetClient = clients.find((c) => c.id === target.clientId);
      setMpesaPhone(targetClient?.phone || '');
    } else {
      setInvoiceId('');
      setAmount(0);
      setMpesaPhone('');
    }
    setPaymentDate('2026-12-11');
    setPaymentTime(getCurrentTimeHHMM());
    setMethod('mpesa');
    setMpesaMode('stk_prompt');
    setStkPin('');
    setReference('');
    setNotes('');
    setStep('entry');
    setCompletedPayment(null);
    setCompletedInvoiceSnapshot(null);
    setError(null);
  }, [open, preselectedInvoice]);

  if (!open) return null;

  const selectedInvoice = invoices.find((i) => i.id === invoiceId);
  const phoneCheck = normalizeKenyanPhone(mpesaPhone);

  const handleInvoiceChange = (nextId: string) => {
    setInvoiceId(nextId);
    const inv = invoices.find((i) => i.id === nextId);
    if (inv) {
      setAmount(inv.balanceDue);
      const client = clientMap.get(inv.clientId);
      if (client?.phone) {
        setMpesaPhone(client.phone);
      }
    }
  };

  const validateBasePayment = () => {
    if (!selectedInvoice) {
      setError('Select an open invoice to apply this payment.');
      return false;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Payment amount must be greater than Ksh 0.00.');
      return false;
    }
    if (amount > selectedInvoice.balanceDue + 0.01) {
      setError(
        `Amount cannot exceed remaining balance of ${formatCurrency(selectedInvoice.balanceDue)}.`
      );
      return false;
    }
    return true;
  };

  const handlePrimarySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!validateBasePayment() || !selectedInvoice) return;

    // Step 1 -> Send STK phone prompt when M-Pesa STK mode is active
    if (method === 'mpesa' && mpesaMode === 'stk_prompt') {
      if (!phoneCheck.valid) {
        setError(phoneCheck.error || 'Enter a valid Kenyan M-Pesa phone number.');
        return;
      }
      setStkPin('');
      setStep('stk_prompt');
      return;
    }

    if (method === 'mpesa' && mpesaMode === 'manual_code' && !reference.trim()) {
      setError('Enter your M-Pesa confirmation code (e.g. ULC8K2M9PQ).');
      return;
    }

    await persistPayment(reference.trim(), notes.trim());
  };

  const handleConfirmStkPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedInvoice) return;
    if (stkPin.trim().length < 4) {
      setError('Enter your 4-digit M-Pesa PIN on the prompt to approve this payment.');
      return;
    }

    const generatedRef = generateMpesaReceiptCode();
    const stkNote = [
      `M-Pesa STK Push to ${phoneCheck.display} (Paybill ${MPESA_PAYBILL_NUMBER})`,
      notes.trim(),
    ]
      .filter(Boolean)
      .join(' · ');

    await persistPayment(generatedRef, stkNote, getCurrentTimeHHMM());
  };

  const persistPayment = async (
    finalRef: string,
    finalNotes: string,
    overrideTime?: string
  ) => {
    if (!selectedInvoice) return;
    const resolvedTime = overrideTime || paymentTime || getCurrentTimeHHMM();
    setSaving(true);
    try {
      const saved = await onSave({
        invoiceId: selectedInvoice.id,
        clientId: selectedInvoice.clientId,
        amount,
        paymentDate,
        paymentTime: resolvedTime,
        method,
        reference: finalRef,
        notes: finalNotes,
      });

      const updatedPaid = selectedInvoice.amountPaid + amount;
      const updatedBalance = Math.max(0, selectedInvoice.balanceDue - amount);
      setCompletedInvoiceSnapshot({
        ...selectedInvoice,
        amountPaid: updatedPaid,
        balanceDue: updatedBalance,
        status: updatedBalance <= 0.01 ? 'paid' : 'partially_paid',
      });
      setCompletedPayment(
        saved || {
          id: `pay_${Date.now()}`,
          ownerId: selectedInvoice.ownerId,
          invoiceId: selectedInvoice.id,
          clientId: selectedInvoice.clientId,
          amount,
          paymentDate,
          paymentTime: resolvedTime,
          method,
          reference: finalRef,
          notes: finalNotes,
        }
      );
      setStep('success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={{ duration: 0.18 }}
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg overflow-hidden shadow-xl"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div>
            <h2 id="payment-modal-title" className="text-base font-semibold text-slate-900 font-display">
              {step === 'stk_prompt'
                ? 'M-Pesa Phone Prompt Sent'
                : step === 'success'
                ? 'Payment Confirmed'
                : 'Record & Pay Invoice'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {step === 'stk_prompt'
                ? 'Check your handset and approve the Paybill STK request'
                : step === 'success'
                ? 'Invoice balance and booking status updated automatically'
                : 'Send an instant M-Pesa prompt or log an offline settlement'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment dialog"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <AnimatePresence mode="wait">
          {step === 'entry' && (
            <motion.form
              key="entry"
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 8 }}
              transition={{ duration: 0.15 }}
              onSubmit={handlePrimarySubmit}
              className="p-6 space-y-4"
            >
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  {error}
                </div>
              )}

              {payableInvoices.length === 0 ? (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-600">
                  All active invoices are currently paid in full. Create or issue a new invoice before recording a payment.
                </div>
              ) : (
                <>
                  <div>
                    <label htmlFor="pay-invoice" className="block text-xs font-medium text-slate-700 mb-1">
                      Target Invoice
                    </label>
                    <select
                      id="pay-invoice"
                      required
                      value={invoiceId}
                      onChange={(e) => handleInvoiceChange(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      {payableInvoices.map((inv) => {
                        const client = clientMap.get(inv.clientId);
                        return (
                          <option key={inv.id} value={inv.id}>
                            {inv.invoiceNumber} — {client?.company || client?.name || 'Client'} (Due {formatCurrency(inv.balanceDue)})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {selectedInvoice && (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between text-xs">
                      <span className="text-slate-600">Remaining Balance Due</span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-semibold text-slate-900">
                          {formatCurrency(selectedInvoice.balanceDue)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAmount(Math.round((selectedInvoice.balanceDue / 2) * 100) / 100)}
                          className="text-blue-700 hover:text-blue-900 font-medium"
                        >
                          50% Deposit
                        </button>
                        <button
                          type="button"
                          onClick={() => setAmount(selectedInvoice.balanceDue)}
                          className="text-blue-700 hover:text-blue-900 font-medium"
                        >
                          Pay Full
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="pay-amount" className="block text-xs font-medium text-slate-700 mb-1">
                        Amount (Ksh)
                      </label>
                      <input
                        id="pay-amount"
                        type="number"
                        min={0.01}
                        step="0.01"
                        required
                        value={amount}
                        onChange={(e) => setAmount(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="pay-date" className="block text-xs font-medium text-slate-700 mb-1">
                        Payment Date
                      </label>
                      <input
                        id="pay-date"
                        type="date"
                        required
                        value={paymentDate}
                        onChange={(e) => setPaymentDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="pay-time" className="block text-xs font-medium text-slate-700 mb-1">
                        Payment Time
                      </label>
                      <input
                        id="pay-time"
                        type="time"
                        required
                        value={paymentTime}
                        onChange={(e) => setPaymentTime(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="pay-method" className="block text-xs font-medium text-slate-700 mb-1">
                      Payment Method
                    </label>
                    <select
                      id="pay-method"
                      value={method}
                      onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="mpesa">MPESA (Phone STK Prompt or Paybill)</option>
                      <option value="bank_transfer">Bank Transfer (EFT)</option>
                      <option value="credit_card">Credit Card</option>
                      <option value="wire">Wire Transfer (RTGS)</option>
                      <option value="check">Cheque</option>
                      <option value="cash">Cash</option>
                    </select>
                  </div>

                  {method === 'mpesa' ? (
                    <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
                          <Smartphone className="w-4 h-4 text-emerald-700" />
                          <span>M-Pesa Express Checkout</span>
                        </div>
                        <div className="inline-flex bg-white border border-emerald-200 rounded-lg p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setMpesaMode('stk_prompt')}
                            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                              mpesaMode === 'stk_prompt'
                                ? 'bg-emerald-700 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Prompt Phone
                          </button>
                          <button
                            type="button"
                            onClick={() => setMpesaMode('manual_code')}
                            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                              mpesaMode === 'manual_code'
                                ? 'bg-emerald-700 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Enter Code
                          </button>
                        </div>
                      </div>

                      {mpesaMode === 'stk_prompt' ? (
                        <div className="space-y-2">
                          <label htmlFor="pay-mpesa-phone" className="block text-xs font-medium text-emerald-950">
                            Client M-Pesa Phone Number
                          </label>
                          <input
                            id="pay-mpesa-phone"
                            type="tel"
                            required
                            value={mpesaPhone}
                            onChange={(e) => setMpesaPhone(e.target.value)}
                            placeholder="0712 345 678 or +254 712 345 678"
                            className="w-full px-3 py-2 text-sm font-mono bg-white border border-emerald-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                          />
                          <p className="text-[11px] text-emerald-800">
                            {phoneCheck.valid ? (
                              <>
                                STK push will prompt <span className="font-mono font-semibold">{phoneCheck.display}</span> for Paybill{' '}
                                <span className="font-mono font-semibold">{MPESA_PAYBILL_NUMBER}</span>.
                              </>
                            ) : (
                              'Enter your Kenyan mobile number to receive an instant M-Pesa payment prompt.'
                            )}
                          </p>
                        </div>
                      ) : (
                        <div>
                          <label htmlFor="pay-ref" className="block text-xs font-medium text-emerald-950 mb-1">
                            MPESA Confirmation Code
                          </label>
                          <input
                            id="pay-ref"
                            type="text"
                            required
                            value={reference}
                            onChange={(e) => setReference(e.target.value)}
                            placeholder="e.g. ULC8K2M9PQ"
                            className="w-full px-3 py-2 text-sm font-mono bg-white border border-emerald-300 rounded-lg"
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="pay-ref" className="block text-xs font-medium text-slate-700 mb-1">
                        Transaction Reference
                      </label>
                      <input
                        id="pay-ref"
                        type="text"
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="e.g. EFT-90421 or RTGS-118"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="pay-notes" className="block text-xs font-medium text-slate-700 mb-1">
                      Memo / Notes
                    </label>
                    <input
                      id="pay-notes"
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional payment memo..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                </>
              )}

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3 h-3" />
                  Support: {CUSTOMER_SERVICE_PHONE}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Mail className="w-3 h-3" />
                  {CUSTOMER_SERVICE_EMAIL}
                </span>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                {payableInvoices.length > 0 && (
                  <button
                    type="submit"
                    disabled={saving}
                    className={`px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 transition-colors ${
                      method === 'mpesa' && mpesaMode === 'stk_prompt'
                        ? 'bg-emerald-700 hover:bg-emerald-800'
                        : 'bg-slate-900 hover:bg-slate-800'
                    }`}
                  >
                    {saving
                      ? 'Processing...'
                      : method === 'mpesa' && mpesaMode === 'stk_prompt'
                      ? 'Send M-Pesa STK Prompt'
                      : 'Confirm Payment'}
                  </button>
                )}
              </div>
            </motion.form>
          )}

          {step === 'stk_prompt' && selectedInvoice && (
            <motion.form
              key="stk_prompt"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.18 }}
              onSubmit={handleConfirmStkPrompt}
              className="p-6 space-y-5"
            >
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  {error}
                </div>
              )}

              {/* Safaricom M-Pesa SIM Toolkit Prompt Card */}
              <div className="bg-slate-900 text-white rounded-2xl p-5 border border-slate-800 shadow-inner space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center">
                      <Smartphone className="w-4 h-4 text-emerald-300" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-emerald-300">SAFARICOM M-PESA STK PUSH</p>
                      <p className="text-xs text-slate-300 font-mono">To {phoneCheck.display}</p>
                    </div>
                  </div>
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                </div>

                <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-4 space-y-2 text-xs">
                  <p className="text-slate-200 leading-relaxed">
                    Do you want to pay <span className="font-mono font-bold text-white">{formatCurrency(amount)}</span> to{' '}
                    <span className="font-semibold text-emerald-300">A&amp;A EVENTS LTD</span>?
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-700/80 font-mono text-[11px] text-slate-300">
                    <div>
                      <span className="text-slate-400 block">Paybill</span>
                      <span className="text-white font-semibold">{MPESA_PAYBILL_NUMBER}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Account</span>
                      <span className="text-white font-semibold">{selectedInvoice.invoiceNumber}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="stk-pin" className="block text-xs font-medium text-slate-200 mb-1.5">
                    Enter 4-digit M-Pesa PIN to Approve Prompt
                  </label>
                  <input
                    id="stk-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    autoFocus
                    required
                    value={stkPin}
                    onChange={(e) => setStkPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="w-full px-3 py-2.5 text-center text-lg tracking-[0.5em] font-mono bg-slate-950 text-white border border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-400"
                  />
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    Simulated handset prompt for {phoneCheck.display} — enter any 4 digits (e.g. 1234) to complete.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep('entry');
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Change Number
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors"
                >
                  {saving ? 'Confirming M-Pesa...' : 'Approve & Complete Payment'}
                </button>
              </div>
            </motion.form>
          )}

          {step === 'success' && completedPayment && completedInvoiceSnapshot && (
            <motion.div
              key="success"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.2 }}
              className="p-6 text-center space-y-5"
            >
              <motion.div
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto"
              >
                <CheckCircle2 className="w-8 h-8 text-emerald-600" />
              </motion.div>

              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {completedPayment.method === 'mpesa' ? 'M-Pesa Receipt Confirmed' : 'Payment Recorded'}
                  </span>
                </div>
                <h3 className="text-lg font-bold text-slate-900 font-mono">
                  {formatCurrency(completedPayment.amount)}
                </h3>
                <p className="text-xs text-slate-600">
                  Applied to <span className="font-mono font-semibold">{completedInvoiceSnapshot.invoiceNumber}</span>
                  {completedPayment.reference ? (
                    <>
                      {' '}
                      · Code <span className="font-mono font-semibold text-slate-900">{completedPayment.reference}</span>
                    </>
                  ) : null}
                </p>
                <p className="text-xs font-mono text-slate-500">
                  {formatDisplayDate(completedPayment.paymentDate)}
                  {completedPayment.paymentTime ? ` at ${formatDisplayTime(completedPayment.paymentTime)}` : ''}
                </p>
                {completedPayment.notes && (
                  <p className="text-xs text-slate-500">{completedPayment.notes}</p>
                )}
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs">
                <span className="text-slate-600">Updated Invoice Balance</span>
                <span className="font-mono font-semibold text-slate-900">
                  {formatCurrency(completedInvoiceSnapshot.balanceDue)}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                {onDownloadReceipt && (
                  <button
                    type="button"
                    onClick={() => onDownloadReceipt(completedPayment, completedInvoiceSnapshot)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Receipt PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
                >
                  Done
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
