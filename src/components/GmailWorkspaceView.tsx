import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FileEdit,
  Inbox,
  LogOut,
  Mail,
  MailOpen,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { CUSTOMER_SERVICE_EMAIL, CUSTOMER_SERVICE_PHONE } from '../constants/support';
import {
  createGmailDraft,
  fetchGmailProfile,
  GmailAuthExpiredError,
  listGmailMessages,
  modifyGmailMessageLabels,
  sendGmailMessage,
  trashGmailMessage,
  type GmailMessageSummary,
  type GmailProfile,
} from '../services/gmail';
import type { Booking, Client, GmailComposePrefill, Invoice, PortalMode } from '../types';
import { formatCurrency } from '../utils/billing';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GmailWorkspaceViewProps {
  portal: PortalMode;
  accessToken: string | null;
  connectedEmail: string | null;
  clients: Client[];
  bookings: Booking[];
  invoices: Invoice[];
  composePrefill?: GmailComposePrefill | null;
  onClearPrefill?: () => void;
  onConnectGmail: () => Promise<{ accessToken: string; email: string }>;
  onDisconnectGmail: () => Promise<void>;
  onAuthExpired: () => void;
  onNotify: (message: string) => void;
}

type FolderId = 'INBOX' | 'SENT' | 'DRAFT' | 'STARRED' | 'ALL';

const FOLDERS: { id: FolderId; label: string; icon: typeof Inbox }[] = [
  { id: 'INBOX', label: 'Inbox', icon: Inbox },
  { id: 'SENT', label: 'Sent', icon: Send },
  { id: 'DRAFT', label: 'Drafts', icon: FileEdit },
  { id: 'STARRED', label: 'Starred', icon: Star },
  { id: 'ALL', label: 'All Mail', icon: Mail },
];

type PendingConfirmation =
  | {
      kind: 'send';
      title: string;
      description: string;
      confirmLabel: string;
      tone: 'primary' | 'danger';
      payload: {
        to: string;
        cc: string;
        subject: string;
        body: string;
        threadId?: string;
      };
    }
  | {
      kind: 'draft';
      title: string;
      description: string;
      confirmLabel: string;
      tone: 'primary' | 'danger';
      payload: {
        to: string;
        cc: string;
        subject: string;
        body: string;
      };
    }
  | {
      kind: 'modify';
      title: string;
      description: string;
      confirmLabel: string;
      tone: 'primary' | 'danger';
      message: GmailMessageSummary;
      addLabelIds: string[];
      removeLabelIds: string[];
      successNotice: string;
    }
  | {
      kind: 'trash';
      title: string;
      description: string;
      confirmLabel: string;
      tone: 'primary' | 'danger';
      message: GmailMessageSummary;
    };

function formatMessageDate(internalDateMs: number, fallbackDate: string): string {
  if (internalDateMs > 0) {
    return new Date(internalDateMs).toLocaleString('en-KE', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return fallbackDate || '';
}

function extractEmailAddress(fromHeader: string): string {
  const match = fromHeader.match(/<([^>]+)>/);
  return (match ? match[1] : fromHeader).trim();
}

export function GmailWorkspaceView({
  portal,
  accessToken,
  connectedEmail,
  clients,
  bookings,
  invoices,
  composePrefill,
  onClearPrefill,
  onConnectGmail,
  onDisconnectGmail,
  onAuthExpired,
  onNotify,
}: GmailWorkspaceViewProps) {
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [profile, setProfile] = useState<GmailProfile | null>(null);
  const [folder, setFolder] = useState<FolderId>('INBOX');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');

  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  // Compose modal/drawer state
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeCc, setComposeCc] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeThreadId, setComposeThreadId] = useState<string | undefined>(undefined);
  const [composeValidationError, setComposeValidationError] = useState<string | null>(null);

  // Explicit confirmation dialog state before mutating/destructive Gmail operations
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);
  const [executingMutation, setExecutingMutation] = useState(false);

  const selectedMessage = messages.find((m) => m.id === selectedId) ?? messages[0] ?? null;

  const handleApiFailure = useCallback(
    (err: unknown) => {
      if (err instanceof GmailAuthExpiredError) {
        onAuthExpired();
        setConnectError(err.message);
        return;
      }
      setApiError(err instanceof Error ? err.message : 'Unable to reach Gmail right now.');
    },
    [onAuthExpired]
  );

  const loadMailbox = useCallback(
    async (token: string, targetFolder: FolderId, q: string) => {
      setLoadingMessages(true);
      setApiError(null);
      try {
        const [prof, list] = await Promise.all([
          fetchGmailProfile(token),
          listGmailMessages(token, {
            labelId: targetFolder,
            query: q,
            maxResults: 15,
          }),
        ]);
        setProfile(prof);
        setMessages(list);
        setSelectedId((prev) =>
          prev && list.some((m) => m.id === prev) ? prev : list[0]?.id ?? null
        );
      } catch (err) {
        handleApiFailure(err);
      } finally {
        setLoadingMessages(false);
      }
    },
    [handleApiFailure]
  );

  useEffect(() => {
    if (!accessToken) {
      setProfile(null);
      setMessages([]);
      setSelectedId(null);
      return;
    }
    void loadMailbox(accessToken, folder, activeQuery);
  }, [accessToken, folder, activeQuery, loadMailbox]);

  // Apply external compose prefill (e.g. "Email via Gmail" from Invoices or Client support)
  useEffect(() => {
    if (!composePrefill || !accessToken) return;
    setComposeTo(composePrefill.to);
    setComposeCc('');
    setComposeSubject(composePrefill.subject);
    setComposeBody(composePrefill.body);
    setComposeThreadId(undefined);
    setComposeValidationError(null);
    setComposeOpen(true);
    onClearPrefill?.();
  }, [composePrefill, accessToken, onClearPrefill]);

  const handleConnect = async () => {
    setConnecting(true);
    setConnectError(null);
    try {
      const res = await onConnectGmail();
      onNotify(`Connected Gmail account ${res.email || ''}`.trim());
    } catch (err) {
      setConnectError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or could not grant Gmail access.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const openBlankCompose = () => {
    setComposeTo(portal === 'client' ? CUSTOMER_SERVICE_EMAIL : '');
    setComposeCc('');
    setComposeSubject('');
    setComposeBody('');
    setComposeThreadId(undefined);
    setComposeValidationError(null);
    setComposeOpen(true);
  };

  const openReplyCompose = (msg: GmailMessageSummary) => {
    const replyTarget = extractEmailAddress(msg.from);
    const subjectLine = msg.subject.toLowerCase().startsWith('re:')
      ? msg.subject
      : `Re: ${msg.subject}`;
    setComposeTo(replyTarget);
    setComposeCc('');
    setComposeSubject(subjectLine);
    setComposeBody(
      `\n\n--- On ${msg.date || 'earlier'}, ${msg.from} wrote ---\n${msg.bodyText.slice(0, 600)}`
    );
    setComposeThreadId(msg.threadId);
    setComposeValidationError(null);
    setComposeOpen(true);
  };

  const applyTemplate = (templateId: string) => {
    if (templateId === 'support_inquiry') {
      setComposeTo(CUSTOMER_SERVICE_EMAIL);
      setComposeSubject('Venue Booking & Event Inquiry — A&A events');
      setComposeBody(
        `Hello A&A events Customer Service,\n\nI would like to inquire about venue availability and billing.\n\nPreferred Venue / City:\nEvent Date:\nEstimated Guests:\n\nThank you!`
      );
      return;
    }

    const latestInvoice = invoices[0];
    const matchedClient = latestInvoice
      ? clients.find((c) => c.id === latestInvoice.clientId)
      : clients[0];
    const matchedBooking = latestInvoice
      ? bookings.find((b) => b.id === latestInvoice.bookingId)
      : bookings[0];

    if (templateId === 'invoice_reminder' && latestInvoice) {
      setComposeTo(matchedClient?.email || '');
      setComposeSubject(`Invoice ${latestInvoice.invoiceNumber} — A&A events`);
      setComposeBody(
        `Hello ${matchedClient?.name || 'Client'},\n\nPlease find the summary for invoice ${latestInvoice.invoiceNumber}${
          matchedBooking ? ` (${matchedBooking.eventTitle})` : ''
        }:\n\n• Total Amount: ${formatCurrency(latestInvoice.totalAmount)}\n• Amount Paid: ${formatCurrency(latestInvoice.amountPaid)}\n• Balance Due: ${formatCurrency(latestInvoice.balanceDue)}\n• Due Date: ${latestInvoice.dueDate}\n\nYou can settle your balance via M-Pesa or card in the A&A events Client Portal.\n\nWarm regards,\nA&A events\nCustomer Service: ${CUSTOMER_SERVICE_PHONE} | ${CUSTOMER_SERVICE_EMAIL}`
      );
    } else if (templateId === 'booking_confirm' && matchedBooking) {
      const bkClient = clients.find((c) => c.id === matchedBooking.clientId);
      setComposeTo(bkClient?.email || '');
      setComposeSubject(`Booking Confirmation: ${matchedBooking.eventTitle}`);
      setComposeBody(
        `Hello ${bkClient?.name || 'Client'},\n\nWe are pleased to confirm your reservation with A&A events:\n\n• Event: ${matchedBooking.eventTitle}\n• Date: ${matchedBooking.eventDate} (${matchedBooking.startTime}–${matchedBooking.endTime})\n• Guests: ${matchedBooking.guestCount}\n• Quoted Total: ${formatCurrency(matchedBooking.quotedTotal)}\n\nPlease reach us at ${CUSTOMER_SERVICE_PHONE} or ${CUSTOMER_SERVICE_EMAIL} if you need any adjustments.\n\nWarm regards,\nA&A events`
      );
    }
  };

  const requestConfirmSend = () => {
    if (!composeTo.trim() || !composeTo.includes('@')) {
      setComposeValidationError('Please enter a valid recipient email address.');
      return;
    }
    if (!composeSubject.trim()) {
      setComposeValidationError('Please enter an email subject.');
      return;
    }
    setComposeValidationError(null);
    setConfirmation({
      kind: 'send',
      title: 'Confirm Send Email via Gmail',
      description: `Send this email from ${profile?.emailAddress || connectedEmail || 'your Google account'} to ${composeTo.trim()}?`,
      confirmLabel: 'Send Email',
      tone: 'primary',
      payload: {
        to: composeTo.trim(),
        cc: composeCc.trim(),
        subject: composeSubject.trim(),
        body: composeBody,
        threadId: composeThreadId,
      },
    });
  };

  const requestConfirmDraft = () => {
    if (!composeTo.trim() || !composeTo.includes('@')) {
      setComposeValidationError('Please enter a recipient email before saving a draft.');
      return;
    }
    if (!composeSubject.trim()) {
      setComposeValidationError('Please enter a subject before saving a draft.');
      return;
    }
    setComposeValidationError(null);
    setConfirmation({
      kind: 'draft',
      title: 'Confirm Save Gmail Draft',
      description: `Save a draft addressed to ${composeTo.trim()} in your Gmail Drafts folder?`,
      confirmLabel: 'Save Draft',
      tone: 'primary',
      payload: {
        to: composeTo.trim(),
        cc: composeCc.trim(),
        subject: composeSubject.trim(),
        body: composeBody,
      },
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmation || !accessToken) return;
    setExecutingMutation(true);
    setApiError(null);
    try {
      if (confirmation.kind === 'send') {
        await sendGmailMessage(accessToken, {
          ...confirmation.payload,
          from: profile?.emailAddress || connectedEmail || undefined,
        });
        setComposeOpen(false);
        setConfirmation(null);
        onNotify(`Email sent to ${confirmation.payload.to} via Gmail.`);
        await loadMailbox(accessToken, folder, activeQuery);
      } else if (confirmation.kind === 'draft') {
        await createGmailDraft(accessToken, {
          ...confirmation.payload,
          from: profile?.emailAddress || connectedEmail || undefined,
        });
        setComposeOpen(false);
        setConfirmation(null);
        onNotify(`Draft saved in Gmail for ${confirmation.payload.to}.`);
        if (folder === 'DRAFT') {
          await loadMailbox(accessToken, folder, activeQuery);
        }
      } else if (confirmation.kind === 'modify') {
        await modifyGmailMessageLabels(accessToken, confirmation.message.id, {
          addLabelIds: confirmation.addLabelIds,
          removeLabelIds: confirmation.removeLabelIds,
        });
        setConfirmation(null);
        onNotify(confirmation.successNotice);
        await loadMailbox(accessToken, folder, activeQuery);
      } else if (confirmation.kind === 'trash') {
        await trashGmailMessage(accessToken, confirmation.message.id);
        setConfirmation(null);
        onNotify(`Moved "${confirmation.message.subject}" to Gmail Trash.`);
        await loadMailbox(accessToken, folder, activeQuery);
      }
    } catch (err) {
      setConfirmation(null);
      handleApiFailure(err);
    } finally {
      setExecutingMutation(false);
    }
  };

  if (!accessToken) {
    return (
      <section className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 max-w-2xl mx-auto shadow-xs space-y-6">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <Mail className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-slate-900 font-display">
              Connect Gmail to {portal === 'admin' ? 'A&A events Admin' : 'Client Portal'}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {portal === 'admin'
                ? 'Sign in with your Google account to read client inquiries, send invoice notices, save drafts, and manage your A&A events inbox directly here.'
                : `Sign in with your Google account to message A&A events (${CUSTOMER_SERVICE_EMAIL}), track replies, and keep all your event correspondence in one place.`}
            </p>
          </div>
        </div>

        {composePrefill && (
          <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 space-y-1">
            <p className="font-semibold">Queued email ready after Google Sign-In:</p>
            <p>
              To: <span className="font-mono">{composePrefill.to || '(select recipient)'}</span> ·{' '}
              Subject: <span className="font-medium">{composePrefill.subject}</span>
            </p>
          </div>
        )}

        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs text-slate-600">
          <div className="flex items-center gap-2 font-semibold text-slate-800">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>Session-only in-memory Gmail authorization</span>
          </div>
          <p className="leading-relaxed">
            Your Gmail OAuth token is kept strictly in memory for this session and automatically cleared when you disconnect or sign out. Every outgoing email, draft, archive, or trash action requires your explicit confirmation first.
          </p>
        </div>

        {connectError && (
          <div
            role="alert"
            className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{connectError}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <GoogleSignInButton onClick={handleConnect} loading={connecting} />
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {/* Gmail Account Status Header */}
      <section className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-slate-900 truncate">
                {profile?.emailAddress || connectedEmail || 'Connected Gmail'}
              </h2>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Gmail Connected
              </span>
            </div>
            {profile && (
              <p className="text-xs text-slate-500 font-mono">
                {profile.messagesTotal.toLocaleString()} messages · {profile.threadsTotal.toLocaleString()} threads
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openBlankCompose}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            Compose Email
          </button>
          <button
            type="button"
            onClick={() => void loadMailbox(accessToken, folder, activeQuery)}
            disabled={loadingMessages}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              void onDisconnectGmail();
              onNotify('Gmail disconnected from this session.');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200"
          >
            <LogOut className="w-3.5 h-3.5" />
            Disconnect Gmail
          </button>
        </div>
      </section>

      {apiError && (
        <div
          role="alert"
          className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center justify-between gap-3"
        >
          <span>{apiError}</span>
          <button
            type="button"
            onClick={() => setApiError(null)}
            className="text-red-700 hover:text-red-900"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Mail Split Workspace */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[560px]">
        {/* Folders & Search + Message List */}
        <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
          <div className="p-3 border-b border-slate-200 space-y-2.5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {FOLDERS.map((item) => {
                const Icon = item.icon;
                const active = folder === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFolder(item.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setActiveQuery(searchInput.trim());
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search Gmail messages"
                  placeholder="Search subject, sender, invoice #..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
              >
                Search
              </button>
              {activeQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setActiveQuery('');
                  }}
                  className="px-2 py-1.5 text-xs text-slate-500 hover:text-slate-900"
                >
                  Clear
                </button>
              )}
            </form>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-200 max-h-[520px]">
            {loadingMessages ? (
              <div className="p-6 space-y-3">
                <div className="h-14 bg-slate-100 rounded-lg animate-pulse" />
                <div className="h-14 bg-slate-100 rounded-lg animate-pulse" />
                <div className="h-14 bg-slate-100 rounded-lg animate-pulse" />
              </div>
            ) : messages.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Mail className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm text-slate-600">No messages found in {folder.toLowerCase()}.</p>
                <button
                  type="button"
                  onClick={openBlankCompose}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                >
                  Compose Message
                </button>
              </div>
            ) : (
              messages.map((msg) => {
                const isSelected = selectedMessage?.id === msg.id;
                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => setSelectedId(msg.id)}
                    className={`w-full text-left px-4 py-3 transition-colors space-y-1 ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs truncate ${
                          msg.isUnread ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                        }`}
                      >
                        {msg.from}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                        {formatMessageDate(msg.internalDateMs, msg.date)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {msg.isUnread && (
                        <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" aria-label="Unread" />
                      )}
                      <p
                        className={`text-xs truncate ${
                          msg.isUnread ? 'font-semibold text-slate-900' : 'text-slate-700'
                        }`}
                      >
                        {msg.subject}
                      </p>
                    </div>
                    <p className="text-xs text-slate-500 line-clamp-1">{msg.snippet}</p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Message Reader */}
        <div className="lg:col-span-7 flex flex-col">
          {!selectedMessage ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-slate-500 space-y-2">
              <MailOpen className="w-8 h-8 text-slate-300" />
              <p className="text-sm">Select an email to read its contents or compose a new message.</p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col">
              <div className="px-5 py-4 border-b border-slate-200 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="text-base font-semibold text-slate-900 leading-snug">
                    {selectedMessage.subject}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openReplyCompose(selectedMessage)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                    >
                      <Reply className="w-3.5 h-3.5" />
                      Reply
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmation({
                          kind: 'modify',
                          title: selectedMessage.isUnread
                            ? 'Mark Email as Read'
                            : 'Mark Email as Unread',
                          description: selectedMessage.isUnread
                            ? `Remove the UNREAD label from "${selectedMessage.subject}"?`
                            : `Add the UNREAD label to "${selectedMessage.subject}"?`,
                          confirmLabel: selectedMessage.isUnread ? 'Mark Read' : 'Mark Unread',
                          tone: 'primary',
                          message: selectedMessage,
                          addLabelIds: selectedMessage.isUnread ? [] : ['UNREAD'],
                          removeLabelIds: selectedMessage.isUnread ? ['UNREAD'] : [],
                          successNotice: selectedMessage.isUnread
                            ? 'Marked message as read.'
                            : 'Marked message as unread.',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                    >
                      <MailOpen className="w-3.5 h-3.5" />
                      {selectedMessage.isUnread ? 'Mark Read' : 'Mark Unread'}
                    </button>
                    {selectedMessage.labelIds.includes('INBOX') && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmation({
                            kind: 'modify',
                            title: 'Archive Email',
                            description: `Archive "${selectedMessage.subject}" by removing it from your Gmail Inbox?`,
                            confirmLabel: 'Archive',
                            tone: 'primary',
                            message: selectedMessage,
                            addLabelIds: [],
                            removeLabelIds: ['INBOX'],
                            successNotice: 'Archived message from Inbox.',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        Archive
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmation({
                          kind: 'trash',
                          title: 'Move Email to Trash',
                          description: `Move "${selectedMessage.subject}" to your Gmail Trash?`,
                          confirmLabel: 'Move to Trash',
                          tone: 'danger',
                          message: selectedMessage,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Trash
                    </button>
                  </div>
                </div>

                <div className="text-xs text-slate-600 space-y-0.5">
                  <p>
                    <span className="font-medium text-slate-500">From:</span> {selectedMessage.from}
                  </p>
                  {selectedMessage.to && (
                    <p>
                      <span className="font-medium text-slate-500">To:</span> {selectedMessage.to}
                    </p>
                  )}
                  {selectedMessage.date && (
                    <p className="font-mono text-[11px] text-slate-400">{selectedMessage.date}</p>
                  )}
                </div>
              </div>

              <div className="p-5 flex-1 overflow-y-auto bg-slate-50/40">
                <pre className="whitespace-pre-wrap break-words font-sans text-sm text-slate-800 leading-relaxed">
                  {selectedMessage.bodyText || '(Empty message body)'}
                </pre>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Compose Email Modal */}
      {composeOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gmail-compose-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 id="gmail-compose-title" className="text-base font-semibold text-slate-900">
                  Compose Gmail Message
                </h3>
                <p className="text-xs text-slate-500">
                  Sending from {profile?.emailAddress || connectedEmail}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                aria-label="Close compose window"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {/* Helpful Templates */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-slate-500">Quick Templates:</span>
                {portal === 'admin' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => applyTemplate('invoice_reminder')}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-medium"
                    >
                      Invoice Notice
                    </button>
                    <button
                      type="button"
                      onClick={() => applyTemplate('booking_confirm')}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-medium"
                    >
                      Booking Confirmation
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => applyTemplate('support_inquiry')}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-medium"
                  >
                    Message A&amp;A Customer Service
                  </button>
                )}
              </div>

              {portal === 'admin' && clients.length > 0 && (
                <div>
                  <label htmlFor="gmail-client-pick" className="block text-xs font-medium text-slate-600 mb-1">
                    Pick Client Recipient (optional)
                  </label>
                  <select
                    id="gmail-client-pick"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setComposeTo(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Choose from A&amp;A events client directory...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.email}>
                        {c.company ? `${c.company} (${c.name})` : c.name} — {c.email}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="gmail-to" className="block text-xs font-medium text-slate-700 mb-1">
                    To *
                  </label>
                  <input
                    id="gmail-to"
                    type="email"
                    required
                    value={composeTo}
                    onChange={(e) => setComposeTo(e.target.value)}
                    placeholder="recipient@example.com"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="gmail-cc" className="block text-xs font-medium text-slate-700 mb-1">
                    Cc (optional)
                  </label>
                  <input
                    id="gmail-cc"
                    type="text"
                    value={composeCc}
                    onChange={(e) => setComposeCc(e.target.value)}
                    placeholder="optional@example.com"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="gmail-subject" className="block text-xs font-medium text-slate-700 mb-1">
                  Subject *
                </label>
                <input
                  id="gmail-subject"
                  type="text"
                  required
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Invoice / Venue Reservation Update"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="gmail-body" className="block text-xs font-medium text-slate-700 mb-1">
                  Message
                </label>
                <textarea
                  id="gmail-body"
                  rows={8}
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  placeholder="Write your email message..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg resize-y"
                />
              </div>

              {composeValidationError && (
                <p role="alert" className="text-xs text-red-700">
                  {composeValidationError}
                </p>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={requestConfirmDraft}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
              >
                <FileEdit className="w-3.5 h-3.5" />
                Save as Draft
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={requestConfirmSend}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                >
                  <Send className="w-3.5 h-3.5" />
                  Review &amp; Send
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal for ALL mutating / destructive Gmail actions */}
      {confirmation && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gmail-confirm-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  confirmation.tone === 'danger'
                    ? 'bg-red-50 text-red-700'
                    : 'bg-blue-50 text-blue-700'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 id="gmail-confirm-title" className="text-sm font-bold text-slate-900">
                  {confirmation.title}
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {confirmation.description}
                </p>
              </div>
            </div>

            {(confirmation.kind === 'send' || confirmation.kind === 'draft') && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                <p>
                  <span className="font-semibold text-slate-700">To:</span> {confirmation.payload.to}
                </p>
                {confirmation.payload.cc && (
                  <p>
                    <span className="font-semibold text-slate-700">Cc:</span>{' '}
                    {confirmation.payload.cc}
                  </p>
                )}
                <p>
                  <span className="font-semibold text-slate-700">Subject:</span>{' '}
                  {confirmation.payload.subject}
                </p>
                <p className="text-slate-500 line-clamp-3 pt-1 border-t border-slate-200 mt-1">
                  {confirmation.payload.body || '(Empty message body)'}
                </p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={executingMutation}
                onClick={() => setConfirmation(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={executingMutation}
                onClick={() => void executeConfirmedAction()}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 ${
                  confirmation.tone === 'danger'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {executingMutation ? 'Working...' : confirmation.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
