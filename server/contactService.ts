import crypto from 'crypto';
import { Resend, type CreateEmailOptions, type CreateEmailResponse } from 'resend';

const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;
const MAX_SUBJECT_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 5000;

export const DEFAULT_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 5;
export const DEFAULT_DUPLICATE_WINDOW_MS = 60 * 1000; // 60 seconds

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface SanitizedContactInput {
  name: string;
  email: string;
  subject: string;
  message: string;
}

export interface ContactSubmissionResponse {
  statusCode: number;
  retryAfterSeconds?: number;
  body: {
    success: boolean;
    message?: string;
    emailId?: string;
    error?: string;
  };
}

export type SendEmailFn = (payload: CreateEmailOptions) => Promise<CreateEmailResponse>;

export interface ContactServiceOptions {
  body: unknown;
  clientIp: string;
  now?: number;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  duplicateWindowMs?: number;
  sendEmailOverride?: SendEmailFn;
}

// In-memory stores (persist across warm serverless invocations and Express runtime)
const rateLimitStore = new Map<string, number[]>();
const recentSubmissionStore = new Map<string, number>();
const inFlightFingerprints = new Set<string>();

/**
 * Resets rate-limit and deduplication stores. Intended exclusively for automated tests.
 */
export function resetContactGuardsForTests(): void {
  rateLimitStore.clear();
  recentSubmissionStore.clear();
  inFlightFingerprints.clear();
}

/**
 * Extracts a client IP address from Node/Express/Vercel request headers safely.
 */
export function extractClientIp(
  headers: Record<string, string | string[] | undefined>,
  remoteAddress?: string
): string {
  const forwarded = headers['x-forwarded-for'];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (rawForwarded && typeof rawForwarded === 'string') {
    const firstIp = rawForwarded.split(',')[0]?.trim();
    if (firstIp) return firstIp;
  }

  const realIp = headers['x-real-ip'];
  const rawRealIp = Array.isArray(realIp) ? realIp[0] : realIp;
  if (rawRealIp && typeof rawRealIp === 'string' && rawRealIp.trim()) {
    return rawRealIp.trim();
  }

  return remoteAddress?.trim() || 'unknown';
}

function stripControlChars(value: string, allowNewlines: boolean): string {
  if (allowNewlines) {
    return value
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim();
  }
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
}

/**
 * Escapes HTML special characters to neutralize injection in HTML emails.
 */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"'/]/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '/': '&#x2F;'
  }[ch] || ch));
}

function redactSecrets(message: string): string {
  return message
    .replace(/\bre_[A-Za-z0-9_]{8,}\b/g, 're_[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]');
}

function extractEmailAddress(rawValue: string): string {
  const trimmed = rawValue.trim();
  const bracketMatch = trimmed.match(/<([^<>]+)>/);
  return (bracketMatch ? bracketMatch[1] : trimmed).trim();
}

/**
 * Validates and sanitizes raw contact payload fields.
 */
export function validateAndSanitizeContactInput(
  rawBody: unknown
): { ok: true; data: SanitizedContactInput } | { ok: false; error: string } {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, error: 'Invalid request payload.' };
  }

  const record = rawBody as Record<string, unknown>;
  const rawName = record.name;
  const rawEmail = record.email;
  const rawSubject = record.subject;
  const rawMessage = record.message;

  if (
    typeof rawName !== 'string' ||
    typeof rawEmail !== 'string' ||
    typeof rawSubject !== 'string' ||
    typeof rawMessage !== 'string'
  ) {
    return { ok: false, error: 'All fields (name, email, subject, message) are required.' };
  }

  const name = stripControlChars(rawName, false);
  const email = stripControlChars(rawEmail, false).toLowerCase();
  const subject = stripControlChars(rawSubject, false);
  const message = stripControlChars(rawMessage, true);

  if (!name || !email || !subject || !message) {
    return { ok: false, error: 'All fields (name, email, subject, message) are required.' };
  }

  if (name.length > MAX_NAME_LENGTH) {
    return { ok: false, error: `Name must be ${MAX_NAME_LENGTH} characters or fewer.` };
  }

  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(email)) {
    return { ok: false, error: 'Please provide a valid email address.' };
  }

  if (subject.length > MAX_SUBJECT_LENGTH) {
    return { ok: false, error: `Subject must be ${MAX_SUBJECT_LENGTH} characters or fewer.` };
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.` };
  }

  return {
    ok: true,
    data: { name, email, subject, message }
  };
}

/**
 * Enforces sliding-window rate limiting per client IP.
 */
export function checkContactRateLimit(
  clientIp: string,
  now: number,
  maxRequests = DEFAULT_RATE_LIMIT_MAX_REQUESTS,
  windowMs = DEFAULT_RATE_LIMIT_WINDOW_MS
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const cutoff = now - windowMs;

  // Prune stale IPs opportunistically to keep memory bounded
  for (const [ip, timestamps] of rateLimitStore.entries()) {
    const active = timestamps.filter(ts => ts > cutoff);
    if (active.length === 0) {
      rateLimitStore.delete(ip);
    } else if (active.length !== timestamps.length) {
      rateLimitStore.set(ip, active);
    }
  }

  const timestamps = rateLimitStore.get(clientIp) || [];
  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  timestamps.push(now);
  rateLimitStore.set(clientIp, timestamps);
  return { allowed: true };
}

function buildSubmissionFingerprint(input: SanitizedContactInput): string {
  const normalized = `${input.email}|${input.subject.toLowerCase()}|${input.message}`;
  return crypto.createHash('sha256').update(normalized, 'utf-8').digest('hex');
}

function pruneExpiredDuplicates(now: number): void {
  for (const [hash, expiresAt] of recentSubmissionStore.entries()) {
    if (expiresAt <= now) {
      recentSubmissionStore.delete(hash);
    }
  }
}

/**
 * Generates a professional HTML email body containing all sanitized inquiry details.
 */
export function buildContactEmailHtml(
  input: SanitizedContactInput,
  submittedAtIso: string
): string {
  const safeName = escapeHtml(input.name);
  const safeEmail = escapeHtml(input.email);
  const safeSubject = escapeHtml(input.subject);
  const safeTimestamp = escapeHtml(submittedAtIso);
  const safeMessageHtml = escapeHtml(input.message).replace(/\n/g, '<br />');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeSubject}</title>
</head>
<body style="margin:0;padding:24px;background-color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;background-color:#091022;border:1px solid #1e293b;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="height:4px;background:linear-gradient(90deg,#06b6d4,#3b82f6,#8b5cf6);"></td>
    </tr>
    <tr>
      <td style="padding:28px 28px 16px 28px;border-bottom:1px solid #1e293b;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#22d3ee;margin-bottom:8px;">
          Dr. P. Chinnasamy &bull; Academic Portfolio Inquiry
        </div>
        <h1 style="margin:0;font-size:20px;line-height:1.35;color:#f8fafc;font-weight:700;">
          ${safeSubject}
        </h1>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 28px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;border:1px solid #1e293b;border-radius:12px;margin-bottom:20px;">
          <tr>
            <td style="padding:12px 16px;border-bottom:1px solid #1e293b;width:130px;font-size:12px;color:#94a3b8;font-weight:600;">
              Visitor Name
            </td>
            <td style="padding:12px 16px;border-bottom:1px solid #1e293b;font-size:14px;color:#f1f5f9;font-weight:600;">
              ${safeName}
            </td>
          </tr>
          <tr>
            <td style="padding:12px 16px;border-bottom:1px solid #1e293b;font-size:12px;color:#94a3b8;font-weight:600;">
              Visitor Email
            </td>
            <td style="padding:12px 16px;border-bottom:1px solid #1e293b;font-size:14px;">
              <a href="mailto:${safeEmail}" style="color:#38bdf8;text-decoration:none;font-weight:600;">${safeEmail}</a>
            </td>
          </tr>
          <tr>
            <td style="padding:12px 16px;font-size:12px;color:#94a3b8;font-weight:600;">
              Submitted At
            </td>
            <td style="padding:12px 16px;font-size:13px;color:#cbd5e1;">
              ${safeTimestamp}
            </td>
          </tr>
        </table>

        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#94a3b8;margin-bottom:8px;">
          Message
        </div>
        <div style="padding:18px;background-color:#0f172a;border:1px solid #1e293b;border-radius:12px;font-size:14px;line-height:1.65;color:#e2e8f0;">
          ${safeMessageHtml}
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px 24px 28px;border-top:1px solid #1e293b;font-size:12px;color:#94a3b8;line-height:1.5;">
        Hit <strong style="color:#cbd5e1;">Reply</strong> to respond directly to <a href="mailto:${safeEmail}" style="color:#38bdf8;text-decoration:none;">${safeName} (${safeEmail})</a>.
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Generates plain-text fallback email content.
 */
export function buildContactEmailText(
  input: SanitizedContactInput,
  submittedAtIso: string
): string {
  return [
    'New Portfolio Inquiry - Dr. P. Chinnasamy Portfolio',
    '====================================================',
    `Visitor Name:  ${input.name}`,
    `Visitor Email: ${input.email}`,
    `Subject:       ${input.subject}`,
    `Submitted At:  ${submittedAtIso}`,
    '',
    'Message:',
    '--------',
    input.message,
    '',
    `Reply directly to this email to contact ${input.name} (${input.email}).`
  ].join('\n');
}

function validateEmailServiceConfig():
  | { ok: true; apiKey: string; from: string; to: string }
  | { ok: false; internalReason: string } {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const rawFrom = (process.env.CONTACT_FROM_EMAIL || '').trim();
  const rawTo = (process.env.CONTACT_TO_EMAIL || '').trim();

  if (!apiKey || !rawFrom || !rawTo) {
    return {
      ok: false,
      internalReason: 'Missing RESEND_API_KEY, CONTACT_FROM_EMAIL, or CONTACT_TO_EMAIL environment variable.'
    };
  }

  const fromAddr = extractEmailAddress(rawFrom);
  const toAddr = extractEmailAddress(rawTo);

  if (!EMAIL_REGEX.test(fromAddr) || !EMAIL_REGEX.test(toAddr)) {
    return {
      ok: false,
      internalReason: 'CONTACT_FROM_EMAIL or CONTACT_TO_EMAIL is not a valid email address.'
    };
  }

  const fromDomain = fromAddr.split('@')[1]?.toLowerCase() || '';
  if (fromDomain === 'chinnasamy.vercel.app' || fromDomain.endsWith('.vercel.app')) {
    return {
      ok: false,
      internalReason: 'Invalid CONTACT_FROM_EMAIL: unverified Vercel domain cannot be used as sender.'
    };
  }

  const formattedFrom = rawFrom.includes('<')
    ? rawFrom
    : `Dr. P. Chinnasamy Portfolio <${fromAddr}>`;

  return { ok: true, apiKey, from: formattedFrom, to: toAddr };
}

/**
 * Processes a contact form submission with rate limiting, validation,
 * duplicate submission guard, and Resend email dispatch.
 */
export async function processContactSubmission(
  options: ContactServiceOptions
): Promise<ContactSubmissionResponse> {
  const now = options.now ?? Date.now();

  const rateResult = checkContactRateLimit(
    options.clientIp,
    now,
    options.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS,
    options.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS
  );

  if (!rateResult.allowed) {
    return {
      statusCode: 429,
      retryAfterSeconds: rateResult.retryAfterSeconds,
      body: {
        success: false,
        error: 'Too many contact requests from this IP. Please wait a few minutes before trying again.'
      }
    };
  }

  const validation = validateAndSanitizeContactInput(options.body);
  if (!validation.ok) {
    return {
      statusCode: 400,
      body: {
        success: false,
        error: validation.error
      }
    };
  }

  const config = validateEmailServiceConfig();
  if (!config.ok) {
    console.error(`[Contact Configuration Error] ${config.internalReason}`);
    return {
      statusCode: 503,
      body: {
        success: false,
        error: 'Email service is temporarily unavailable. Please reach out directly by email or phone.'
      }
    };
  }

  const sanitized = validation.data;
  const duplicateWindowMs = options.duplicateWindowMs ?? DEFAULT_DUPLICATE_WINDOW_MS;
  pruneExpiredDuplicates(now);
  const fingerprint = buildSubmissionFingerprint(sanitized);

  if (inFlightFingerprints.has(fingerprint) || (recentSubmissionStore.get(fingerprint) ?? 0) > now) {
    return {
      statusCode: 409,
      body: {
        success: false,
        error: 'This message was already submitted recently. Please wait a moment before sending the same inquiry again.'
      }
    };
  }

  inFlightFingerprints.add(fingerprint);

  try {
    const submittedAtIso = new Date(now).toISOString();
    const sendEmail: SendEmailFn =
      options.sendEmailOverride ??
      (payload => new Resend(config.apiKey).emails.send(payload));

    const response = await sendEmail({
      from: config.from,
      to: [config.to],
      replyTo: sanitized.email,
      subject: `[Portfolio Inquiry] ${sanitized.subject}`,
      html: buildContactEmailHtml(sanitized, submittedAtIso),
      text: buildContactEmailText(sanitized, submittedAtIso)
    });

    if (response.error || !response.data?.id) {
      const errCode = response.error?.name || 'unknown_error';
      const errStatus = response.error?.statusCode ?? 'unknown';
      console.error(`[Contact Resend Rejection] code=${errCode} status=${errStatus}`);
      return {
        statusCode: 502,
        body: {
          success: false,
          error: 'Unable to send your message right now. Please try again later or email directly.'
        }
      };
    }

    recentSubmissionStore.set(fingerprint, now + duplicateWindowMs);
    console.log(`[Contact Email Accepted] id=${response.data.id} subject="${sanitized.subject}"`);

    return {
      statusCode: 200,
      body: {
        success: true,
        emailId: response.data.id,
        message: 'Message sent successfully! Dr. P. Chinnasamy will get back to you soon.'
      }
    };
  } catch (err: any) {
    const safeMsg = redactSecrets(err?.message || 'Unexpected error sending email');
    console.error(`[Contact Email Exception] ${safeMsg}`);
    return {
      statusCode: 500,
      body: {
        success: false,
        error: 'Failed to process your message right now. Please try again later or email directly.'
      }
    };
  } finally {
    inFlightFingerprints.delete(fingerprint);
  }
}
