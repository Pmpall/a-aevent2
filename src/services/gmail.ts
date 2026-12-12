const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export interface GmailHeader {
  name: string;
  value: string;
}

export interface GmailMessagePart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: {
    size?: number;
    data?: string;
    attachmentId?: string;
  };
  parts?: GmailMessagePart[];
}

export interface GmailMessageRaw {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailMessagePart;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  labelIds: string[];
  isUnread: boolean;
  isStarred: boolean;
  from: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  bodyText: string;
  internalDateMs: number;
}

export interface GmailProfile {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
}

export interface GmailLabelInfo {
  id: string;
  name: string;
  type?: string;
  messagesTotal?: number;
  messagesUnread?: number;
}

export class GmailAuthExpiredError extends Error {
  constructor(message = 'Your Gmail session has expired. Please reconnect your Google account.') {
    super(message);
    this.name = 'GmailAuthExpiredError';
  }
}

export function sanitizeEmailHeaderValue(value: string): string {
  return (value ?? '').replace(/[\r\n\0]+/g, ' ').trim();
}

export function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeBase64UrlUtf8(encoded: string): string {
  if (!encoded) return '';
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export function decodeHtmlEntitiesToPlainText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractHeader(
  headers: GmailHeader[] | undefined,
  headerName: string
): string {
  if (!headers || headers.length === 0) return '';
  const lower = headerName.toLowerCase();
  const match = headers.find((h) => h.name.toLowerCase() === lower);
  return match?.value ?? '';
}

function findPartData(part: GmailMessagePart | undefined, mimeType: string): string | null {
  if (!part) return null;
  if (part.mimeType?.toLowerCase() === mimeType && part.body?.data) {
    return decodeBase64UrlUtf8(part.body.data);
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      const found = findPartData(child, mimeType);
      if (found !== null) return found;
    }
  }
  return null;
}

export function extractPlainTextBody(payload: GmailMessagePart | undefined, fallbackSnippet = ''): string {
  const plain = findPartData(payload, 'text/plain');
  if (plain && plain.trim()) {
    return plain.trim();
  }
  const html = findPartData(payload, 'text/html');
  if (html && html.trim()) {
    const stripped = decodeHtmlEntitiesToPlainText(html);
    if (stripped) return stripped;
  }
  if (payload?.body?.data) {
    const rawDecoded = decodeBase64UrlUtf8(payload.body.data).trim();
    if (rawDecoded) return rawDecoded;
  }
  return fallbackSnippet.trim();
}

export function buildRawMimeMessage(input: {
  to: string;
  subject: string;
  body: string;
  cc?: string;
  from?: string;
  replyToMessageId?: string;
}): string {
  const safeTo = sanitizeEmailHeaderValue(input.to);
  const safeSubject = sanitizeEmailHeaderValue(input.subject);
  const safeCc = input.cc ? sanitizeEmailHeaderValue(input.cc) : '';
  const safeFrom = input.from ? sanitizeEmailHeaderValue(input.from) : '';

  if (!safeTo) {
    throw new Error('Recipient email address is required.');
  }
  if (!safeSubject) {
    throw new Error('Email subject is required.');
  }

  const lines: string[] = [];
  if (safeFrom) lines.push(`From: ${safeFrom}`);
  lines.push(`To: ${safeTo}`);
  if (safeCc) lines.push(`Cc: ${safeCc}`);
  lines.push(`Subject: ${safeSubject}`);
  if (input.replyToMessageId) {
    const safeReplyId = sanitizeEmailHeaderValue(input.replyToMessageId);
    if (safeReplyId) {
      lines.push(`In-Reply-To: ${safeReplyId}`);
      lines.push(`References: ${safeReplyId}`);
    }
  }
  lines.push('MIME-Version: 1.0');
  lines.push('Content-Type: text/plain; charset="UTF-8"');
  lines.push('Content-Transfer-Encoding: 8bit');
  lines.push('');
  lines.push((input.body ?? '').replace(/\r\n/g, '\n'));

  return encodeBase64UrlUtf8(lines.join('\r\n'));
}

export function normalizeGmailMessage(raw: GmailMessageRaw): GmailMessageSummary {
  const headers = raw.payload?.headers;
  const labelIds = Array.isArray(raw.labelIds) ? raw.labelIds : [];
  const snippet = decodeHtmlEntitiesToPlainText(raw.snippet ?? '');
  return {
    id: raw.id,
    threadId: raw.threadId,
    labelIds,
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
    from: extractHeader(headers, 'From') || 'Unknown sender',
    to: extractHeader(headers, 'To'),
    subject: extractHeader(headers, 'Subject') || '(No Subject)',
    date: extractHeader(headers, 'Date'),
    snippet,
    bodyText: extractPlainTextBody(raw.payload, snippet),
    internalDateMs: Number(raw.internalDate || 0),
  };
}

async function gmailFetch<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (response.status === 401) {
    throw new GmailAuthExpiredError();
  }

  if (!response.ok) {
    let errorDetail = `Gmail request failed (${response.status}).`;
    try {
      const payload = (await response.json()) as { error?: { message?: string } };
      if (payload?.error?.message) {
        errorDetail = payload.error.message;
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(errorDetail);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return (await response.json()) as T;
}

export async function fetchGmailProfile(accessToken: string): Promise<GmailProfile> {
  return gmailFetch<GmailProfile>(accessToken, '/profile');
}

export async function fetchGmailLabels(accessToken: string): Promise<GmailLabelInfo[]> {
  const res = await gmailFetch<{ labels?: GmailLabelInfo[] }>(accessToken, '/labels');
  return res.labels ?? [];
}

export async function getGmailMessageDetail(
  accessToken: string,
  messageId: string
): Promise<GmailMessageSummary> {
  const raw = await gmailFetch<GmailMessageRaw>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}?format=full`
  );
  return normalizeGmailMessage(raw);
}

export async function listGmailMessages(
  accessToken: string,
  options: {
    labelId?: string;
    query?: string;
    maxResults?: number;
  } = {}
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams();
  params.set('maxResults', String(options.maxResults ?? 15));
  if (options.labelId && options.labelId !== 'ALL') {
    params.append('labelIds', options.labelId);
  }
  if (options.query && options.query.trim()) {
    params.set('q', options.query.trim());
  }

  const listPayload = await gmailFetch<{ messages?: { id: string; threadId: string }[] }>(
    accessToken,
    `/messages?${params.toString()}`
  );
  const refs = listPayload.messages ?? [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.map((ref) => getGmailMessageDetail(accessToken, ref.id))
  );
  return details;
}

export async function sendGmailMessage(
  accessToken: string,
  input: {
    to: string;
    subject: string;
    body: string;
    cc?: string;
    from?: string;
    threadId?: string;
  }
): Promise<{ id: string; threadId: string }> {
  const raw = buildRawMimeMessage(input);
  return gmailFetch<{ id: string; threadId: string }>(accessToken, '/messages/send', {
    method: 'POST',
    body: JSON.stringify({
      raw,
      ...(input.threadId ? { threadId: input.threadId } : {}),
    }),
  });
}

export async function createGmailDraft(
  accessToken: string,
  input: {
    to: string;
    subject: string;
    body: string;
    cc?: string;
    from?: string;
  }
): Promise<{ id: string }> {
  const raw = buildRawMimeMessage(input);
  return gmailFetch<{ id: string }>(accessToken, '/drafts', {
    method: 'POST',
    body: JSON.stringify({
      message: { raw },
    }),
  });
}

export async function modifyGmailMessageLabels(
  accessToken: string,
  messageId: string,
  changes: { addLabelIds?: string[]; removeLabelIds?: string[] }
): Promise<GmailMessageRaw> {
  return gmailFetch<GmailMessageRaw>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}/modify`,
    {
      method: 'POST',
      body: JSON.stringify({
        addLabelIds: changes.addLabelIds ?? [],
        removeLabelIds: changes.removeLabelIds ?? [],
      }),
    }
  );
}

export async function trashGmailMessage(
  accessToken: string,
  messageId: string
): Promise<GmailMessageRaw> {
  return gmailFetch<GmailMessageRaw>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}/trash`,
    {
      method: 'POST',
    }
  );
}
