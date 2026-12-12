import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRawMimeMessage,
  decodeBase64UrlUtf8,
  encodeBase64UrlUtf8,
  extractPlainTextBody,
  normalizeGmailMessage,
  sanitizeEmailHeaderValue,
} from './gmail.ts';

describe('Gmail MIME & parsing utilities', () => {
  it('encodes and decodes UTF-8 strings cleanly in Base64URL', () => {
    const sample = 'A&A events — Invoice INV-2026-004 · Ksh 145,000.00 (Karibu Nairobi!)';
    const encoded = encodeBase64UrlUtf8(sample);
    assert.ok(!encoded.includes('+'));
    assert.ok(!encoded.includes('/'));
    assert.ok(!encoded.includes('='));
    assert.equal(decodeBase64UrlUtf8(encoded), sample);
  });

  it('strips CR/LF characters from header values to prevent header injection', () => {
    const dirty = 'client@example.com\r\nBcc: attacker@evil.test\nSubject: Hijacked';
    const clean = sanitizeEmailHeaderValue(dirty);
    assert.ok(!clean.includes('\r'));
    assert.ok(!clean.includes('\n'));
    assert.equal(clean, 'client@example.com Bcc: attacker@evil.test Subject: Hijacked');
  });

  it('builds valid Base64URL MIME message with UTF-8 body', () => {
    const raw = buildRawMimeMessage({
      to: 'client@savannah.co.ke\r\n',
      subject: 'Payment Receipt — INV-2026-002',
      body: 'Hello Grace,\n\nThank you for your Ksh 101,500.00 M-Pesa payment.\n\nA&A events',
    });
    const decoded = decodeBase64UrlUtf8(raw);
    assert.match(decoded, /^To: client@savannah\.co\.ke\r\n/);
    assert.match(decoded, /Subject: Payment Receipt — INV-2026-002\r\n/);
    assert.match(decoded, /Content-Type: text\/plain; charset="UTF-8"/);
    assert.match(decoded, /Ksh 101,500\.00 M-Pesa payment\./);
  });

  it('prefers text/plain over text/html in multipart payloads', () => {
    const payload = {
      mimeType: 'multipart/alternative',
      parts: [
        {
          mimeType: 'text/plain',
          body: { data: encodeBase64UrlUtf8('Plain booking confirmation for Diani Reef.') },
        },
        {
          mimeType: 'text/html',
          body: { data: encodeBase64UrlUtf8('<p>HTML confirmation</p>') },
        },
      ],
    };
    assert.equal(extractPlainTextBody(payload), 'Plain booking confirmation for Diani Reef.');
  });

  it('sanitizes HTML-only emails into safe plain text without script/style blocks', () => {
    const rawMessage = {
      id: 'msg_1',
      threadId: 'thr_1',
      labelIds: ['INBOX', 'UNREAD'],
      internalDate: '1765450000000',
      payload: {
        mimeType: 'text/html',
        headers: [
          { name: 'From', value: 'amkevents0@gmail.com' },
          { name: 'To', value: 'client@coastal.co.ke' },
          { name: 'Subject', value: 'Mombasa Venue Inquiry' },
        ],
        body: {
          data: encodeBase64UrlUtf8(
            '<style>.x{color:red}</style><script>alert(1)</script><p>Hello &amp; Karibu!</p><p>See details.</p>'
          ),
        },
      },
    };
    const summary = normalizeGmailMessage(rawMessage);
    assert.equal(summary.isUnread, true);
    assert.equal(summary.from, 'amkevents0@gmail.com');
    assert.equal(summary.subject, 'Mombasa Venue Inquiry');
    assert.equal(summary.bodyText, 'Hello & Karibu!\nSee details.');
  });
});
